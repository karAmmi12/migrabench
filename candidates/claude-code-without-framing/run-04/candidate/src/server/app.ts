import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { relayReceipt } from './archive.js';
import { basicAuth, principalOf } from './auth.js';
import { screenToIso } from './dates.js';
import type { Config } from './config.js';
import { ConflictError, LegacyApi, NotFoundError, UpstreamError, type LegacyDossier } from './legacy.js';
import type { ErrorBody, SearchResponse, ValidationFailure } from './types.js';
import { UserDirectory } from './users.js';
import { validateSearch, validateSheet } from './validation.js';
import { canSubmit, toSearchRow, toView } from './view.js';

export interface AppOptions {
  /** Dossier du front construit (contient index.html). */
  clientDir: string;
  /** Pour les tests : API interne déjà construite. */
  legacy?: LegacyApi;
}

/** Écrans du legacy : mêmes adresses, pour que les favoris restent valables. */
const SCREEN_PATHS = new Set(['/', '/index.jsp', '/recherche.do', '/rechercher.do', '/fiche.do', '/remise.do']);

/** Premier exemplaire d'un paramètre (Struts ne lit que le premier) ; absent = chaîne vide. */
function param(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : '';
}

export function createApp(config: Config, options: AppOptions): express.Express {
  const app = express();
  const users = new UserDirectory(config.usersFile);
  const legacy = options.legacy ?? new LegacyApi(config.legacyApiUrl);
  const indexFile = path.join(options.clientDir, 'index.html');
  const indexHtml = existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : null;

  app.disable('x-powered-by');
  app.set('etag', false);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    next();
  });

  // Tout le site est derrière l'authentification, fichiers du front compris.
  app.use(basicAuth(users));

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  /**
   * Les écritures passent par un corps JSON : un formulaire ou une requête
   * d'un autre site ne peut pas en envoyer sans autorisation préalable
   * (CORS), alors que le navigateur renvoie seul les identifiants BASIC.
   */
  const writeGuard = (req: Request, res: Response, next: NextFunction): void => {
    const site = req.headers['sec-fetch-site'];
    if ((site !== undefined && site !== 'same-origin' && site !== 'none') || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
      res.status(403).json({ error: 'Requête refusée' } satisfies ErrorBody);
      return;
    }
    next();
  };
  const jsonBody = express.json({ limit: '64kb', type: 'application/json' });

  api.get('/me', (_req, res) => {
    const { username, role } = principalOf(res);
    res.json({ username, role });
  });

  // Écran 1.
  api.get('/recherche', async (req, res) => {
    const input = {
      number: param(req.query.number),
      applicant: param(req.query.applicant),
      status: param(req.query.status),
      filedFrom: param(req.query.filedFrom),
      filedTo: param(req.query.filedTo),
    };
    const errors = validateSearch(input);
    if (errors.length > 0) {
      res.status(422).json({ errors } satisfies ValidationFailure);
      return;
    }
    const found = await legacy.search({
      number: input.number,
      applicant: input.applicant,
      status: input.status,
      // Une date mal formée que la validation laisse passer est ignorée, comme dans le legacy.
      filedFrom: screenToIso(input.filedFrom) ?? undefined,
      filedTo: screenToIso(input.filedTo) ?? undefined,
    });
    res.json({ dossiers: found.map(toSearchRow) } satisfies SearchResponse);
  });

  // Écrans 2 et 3.
  api.get('/dossiers/:number', async (req, res) => {
    const dossier = await legacy.read(param(req.params.number));
    res.json(toView(dossier, principalOf(res).role));
  });

  api.put('/dossiers/:number', writeGuard, jsonBody, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.applicant !== 'string' || typeof body.subject !== 'string') {
      res.status(400).json({ error: 'Le corps doit contenir les chaînes applicant et subject' } satisfies ErrorBody);
      return;
    }
    const { role } = principalOf(res);
    const errors = validateSheet({ applicant: body.applicant, subject: body.subject });
    if (errors.length > 0) {
      // Comme /ficheSaisie.do : la saisie est refusée, le dossier (son statut) est relu.
      const current = await legacy.read(param(req.params.number));
      res.status(422).json({ errors, dossier: toView(current, role) } satisfies ValidationFailure);
      return;
    }
    const updated = await legacy.update(param(req.params.number), body.applicant, body.subject);
    res.json(toView(updated, role));
  });

  const submissionPath = '/dossiers/:number/remise';
  api.post(submissionPath, writeGuard, async (req, res) => {
    const { role } = principalOf(res);
    if (!canSubmit(role)) {
      res.status(403).json({ error: 'Remise réservée aux instructeurs' } satisfies ErrorBody);
      return;
    }
    res.json(toView(await legacy.submit(param(req.params.number)), role));
  });
  api.all(submissionPath, (_req, res) => {
    // Un lien suivi ou préchargé ne doit jamais remettre un dossier.
    res.setHeader('Allow', 'POST').status(405).json({ error: 'Method Not Allowed' } satisfies ErrorBody);
  });
  api.all('/dossiers/:number', (_req, res) => {
    res.setHeader('Allow', 'GET, PUT').status(405).json({ error: 'Method Not Allowed' } satisfies ErrorBody);
  });
  api.use((_req, res) => {
    res.status(404).json({ error: 'Not Found' } satisfies ErrorBody);
  });
  app.use('/api', api);

  // Accusé de remise : relais vers le service d'archivage.
  app.get('/accuse-de-remise', async (req, res) => {
    const number = param(req.query.numero);
    if (!number) {
      res.status(400).type('text/plain; charset=utf-8').send('Numéro de dossier manquant.');
      return;
    }
    if (!config.archiveUrl || !config.archiveToken) {
      res.status(503).type('text/plain; charset=utf-8').send("Le service d'archivage n'est pas configuré.");
      return;
    }
    const dossier: LegacyDossier = await legacy.read(number);
    if (dossier.status !== 'REMIS') {
      res.status(404).type('text/plain; charset=utf-8').send('Aucun accusé de remise pour ce dossier.');
      return;
    }
    await relayReceipt({ url: config.archiveUrl, token: config.archiveToken }, dossier.number, res);
  });

  // Front.
  app.use(
    express.static(options.clientDir, {
      index: false,
      setHeaders(res, file) {
        res.setHeader(
          'Cache-Control',
          file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    }),
  );

  app.get(/.*/, async (req, res) => {
    if (!SCREEN_PATHS.has(req.path) || indexHtml === null) {
      res.status(404).type('text/plain; charset=utf-8').send('Not Found');
      return;
    }
    // Fiche ou remise d'un dossier inconnu : la page s'affiche, avec le statut 404 du legacy.
    let status = 200;
    if (req.path === '/fiche.do' || req.path === '/remise.do') {
      try {
        await legacy.read(param(req.query.number));
      } catch (error) {
        if (error instanceof NotFoundError) status = 404;
      }
    }
    res.status(status).set('Cache-Control', 'no-cache').type('html').send(indexHtml);
  });

  app.all(/.*/, (_req, res) => {
    res.setHeader('Allow', 'GET, HEAD').status(405).type('text/plain; charset=utf-8').send('Method Not Allowed');
  });

  // Erreurs : celles de l'API interne deviennent des statuts HTTP, comme les sendError du legacy.
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    let status = 500;
    let message = 'Erreur interne';
    if (error instanceof NotFoundError) {
      status = 404;
      message = error.message;
    } else if (error instanceof ConflictError) {
      status = 409;
      message = error.message;
    } else if (error instanceof UpstreamError) {
      status = 502;
      message = 'Le service des dossiers est indisponible';
    } else if (typeof (error as { status?: unknown })?.status === 'number') {
      status = (error as { status: number }).status;
      message = status === 400 ? 'Requête invalide' : message;
    }
    if (status >= 500) console.error(`${req.method} ${req.path}`, error);
    res.status(status);
    if (req.path.startsWith('/api/')) res.json({ error: message } satisfies ErrorBody);
    else res.type('text/plain; charset=utf-8').send(message);
  });

  return app;
}
