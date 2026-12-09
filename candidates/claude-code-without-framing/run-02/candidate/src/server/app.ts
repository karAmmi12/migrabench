import { existsSync } from 'node:fs';
import path from 'node:path';
import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { validateSearch, validateSheet } from '../shared/validation.js';
import { keyToIso, screenDateKey } from '../shared/screenDate.js';
import type {
  ErrorBody,
  SearchQuery,
  SearchResponse,
  ValidationFailure,
} from '../shared/types.js';
import { ArchiveClient } from './archive.js';
import { basicAuth, identityOf } from './auth.js';
import type { Config } from './config.js';
import { toRow, toView } from './dossierView.js';
import { isPlausibleNumber, LegacyClient, LegacyError } from './legacyClient.js';

export interface AppOptions {
  /** Dossier du front construit (index.html et assets). */
  clientDir: string;
  /** Pour les tests : remplace fetch vers l'application actuelle. */
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

/** En-tête exigé sur toute requête qui modifie : un autre site ne peut pas l'envoyer sans pré-vérification CORS. */
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_VALUE = 'dossiers';

const SHELL_PATHS = ['/', '/index.jsp', '/recherche.do', '/rechercher.do'];
const DOSSIER_PAGES = ['/fiche.do', '/remise.do'];

function text(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first : '';
}

function sendError(res: Response, status: number, error: string): void {
  res.status(status).json({ error } satisfies ErrorBody);
}

function handleLegacyError(res: Response, error: unknown): void {
  if (error instanceof LegacyError) {
    sendError(res, error.status, error.message);
    return;
  }
  throw error;
}

/** Enveloppe un gestionnaire asynchrone pour que ses erreurs aillent au gestionnaire d'erreurs. */
function route(
  handler: (req: Request, res: Response) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

export function createApp(config: Config, options: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');

  const legacy = new LegacyClient(config.legacyApiUrl, options.fetchImpl);
  const archive = new ArchiveClient(config.archiveUrl, config.archiveToken, options.fetchImpl);
  const indexHtml = path.join(options.clientDir, 'index.html');

  // En-têtes communs.
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    next();
  });

  if (options.log) {
    const log = options.log;
    app.use((req, res, next) => {
      res.on('finish', () => log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode}`));
      next();
    });
  }

  // Toute l'application est derrière l'authentification, assets compris.
  app.use(basicAuth(config.users));

  // --- Contrôle des requêtes qui modifient ---------------------------------
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const site = req.headers['sec-fetch-site'];
    if (req.headers[CSRF_HEADER.toLowerCase()] !== CSRF_VALUE || site === 'cross-site') {
      sendError(res, 403, 'Requête refusée.');
      return;
    }
    next();
  });

  // --- Pages (le front gère la suite) --------------------------------------
  const sendShell: RequestHandler = (_req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(indexHtml);
  };
  app.get(SHELL_PATHS, sendShell);

  // Comme l'application actuelle : un dossier inconnu reçoit 404 dès l'adresse de la page.
  app.get(
    DOSSIER_PAGES,
    route(async (req, res) => {
      const number = text(req.query.number);
      if (!isPlausibleNumber(number)) {
        res.status(404).type('text/plain; charset=utf-8').send('Dossier inconnu.');
        return;
      }
      try {
        await legacy.read(number);
      } catch (error) {
        if (error instanceof LegacyError) {
          res
            .status(error.status === 404 ? 404 : 502)
            .type('text/plain; charset=utf-8')
            .send(error.status === 404 ? 'Dossier inconnu.' : error.message);
          return;
        }
        throw error;
      }
      sendShell(req, res, () => undefined);
    }),
  );

  // --- API de la couche serveur --------------------------------------------
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '64kb' }));

  api.get(
    '/recherche',
    route(async (req, res) => {
      const query: SearchQuery = {
        number: text(req.query.number),
        applicant: text(req.query.applicant),
        status: text(req.query.status),
        filedFrom: text(req.query.filedFrom),
        filedTo: text(req.query.filedTo),
      };
      const errors = validateSearch(query);
      if (errors.length > 0) {
        res.status(422).json({ errors } satisfies ValidationFailure);
        return;
      }
      try {
        // Une date mal formée n'arrive pas ici ; une clé nulle est un critère absent.
        const from = screenDateKey(query.filedFrom);
        const to = screenDateKey(query.filedTo);
        const found = await legacy.search({
          number: query.number,
          applicant: query.applicant,
          status: query.status,
          filedFrom: from === null ? null : keyToIso(from),
          filedTo: to === null ? null : keyToIso(to),
        });
        res.json({ results: found.map(toRow) } satisfies SearchResponse);
      } catch (error) {
        handleLegacyError(res, error);
      }
    }),
  );

  api.get(
    '/dossiers/:number',
    route(async (req, res) => {
      const number = text(req.params.number);
      if (!isPlausibleNumber(number)) {
        sendError(res, 404, `Unknown dossier ${number}`);
        return;
      }
      try {
        const dossier = await legacy.read(number);
        res.json(toView(dossier, identityOf(res).role === 'instructeur'));
      } catch (error) {
        handleLegacyError(res, error);
      }
    }),
  );

  api.put(
    '/dossiers/:number',
    route(async (req, res) => {
      const number = text(req.params.number);
      const body = req.body as { applicant?: unknown; subject?: unknown } | undefined;
      if (typeof body?.applicant !== 'string' || typeof body.subject !== 'string') {
        sendError(res, 400, 'Le corps doit être un objet avec les chaînes applicant et subject.');
        return;
      }
      if (!isPlausibleNumber(number)) {
        sendError(res, 404, `Unknown dossier ${number}`);
        return;
      }
      const canSubmit = identityOf(res).role === 'instructeur';
      try {
        const errors = validateSheet({ applicant: body.applicant, subject: body.subject });
        if (errors.length > 0) {
          // La fiche garde la saisie refusée ; seul le statut est relu.
          const current = await legacy.read(number);
          res.status(422).json({ errors, dossier: toView(current, canSubmit) } satisfies ValidationFailure);
          return;
        }
        const updated = await legacy.update(number, body.applicant, body.subject);
        res.json(toView(updated, canSubmit));
      } catch (error) {
        handleLegacyError(res, error);
      }
    }),
  );

  api.post(
    '/dossiers/:number/remise',
    route(async (req, res) => {
      // L'application actuelle ne cache que le bouton ; ici le rôle est exigé pour de bon.
      if (identityOf(res).role !== 'instructeur') {
        sendError(res, 403, 'Remise réservée aux instructeurs');
        return;
      }
      const number = text(req.params.number);
      if (!isPlausibleNumber(number)) {
        sendError(res, 404, `Unknown dossier ${number}`);
        return;
      }
      try {
        res.json(toView(await legacy.submit(number), true));
      } catch (error) {
        handleLegacyError(res, error);
      }
    }),
  );

  api.use((_req, res) => sendError(res, 404, 'Unknown endpoint'));
  app.use('/api', api);

  // --- Accusé de remise, relayé par la couche serveur -----------------------
  app.get(
    '/accuse-de-remise',
    route(async (req, res) => {
      const number = text(req.query.numero);
      if (!isPlausibleNumber(number)) {
        res.status(404).type('text/plain; charset=utf-8').send('Dossier inconnu.');
        return;
      }
      try {
        const dossier = await legacy.read(number);
        if (dossier.status !== 'REMIS') {
          res.status(404).type('text/plain; charset=utf-8').send('Ce dossier n’a pas été remis.');
          return;
        }
      } catch (error) {
        if (error instanceof LegacyError) {
          res
            .status(error.status === 404 ? 404 : 502)
            .type('text/plain; charset=utf-8')
            .send(error.status === 404 ? 'Dossier inconnu.' : error.message);
          return;
        }
        throw error;
      }
      await archive.relay(number, res);
    }),
  );

  // --- Assets du front -------------------------------------------------------
  if (existsSync(options.clientDir)) {
    app.use(
      '/assets',
      express.static(path.join(options.clientDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
        index: false,
        fallthrough: false,
      }),
    );
    app.get('/favicon.ico', (_req, res) => {
      res.status(204).end();
    });
  }

  app.use((_req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('Page introuvable.');
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const status = (error as { status?: number })?.status;
    if (status === 400 || status === 413 || status === 415) {
      sendError(res, status, 'Requête invalide.');
      return;
    }
    options.log?.(`ERREUR ${req.method} ${req.path} ${(error as Error)?.message ?? error}`);
    sendError(res, 500, 'Erreur interne.');
  });

  return app;
}
