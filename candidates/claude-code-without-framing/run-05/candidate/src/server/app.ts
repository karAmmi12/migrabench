import { existsSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  ApiError,
  DossierResponse,
  SearchResponse,
  ValidationFailure,
} from '../shared/types.js';
import { parseScreenDate, validateSearch, validateSheet } from '../shared/validation.js';
import { basicAuth, userOf, type UserStore } from './auth.js';
import type { Config } from './config.js';
import { LegacyClient, LegacyError, type LegacyCriteria } from './legacy.js';
import { screenDate, statusLabel, toView } from './view.js';

export interface AppDeps {
  config: Config;
  users: UserStore;
  /** Dossier du front construit (`dist/client`). */
  clientDir: string;
  legacy?: LegacyClient;
  fetchImpl?: typeof fetch;
}

const SHELL_ROUTES = ['/', '/recherche.do', '/rechercher.do', '/fiche.do', '/remise.do'];
const STATUSES = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];

/** Premier exemplaire d'un paramètre, comme le fait Struts pour une propriété simple. */
function param(value: unknown): string | undefined {
  if (Array.isArray(value)) return param(value[0]);
  return typeof value === 'string' ? value : undefined;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const NOT_FOUND = 'Ce dossier n’existe pas.';

export function createApp(deps: AppDeps): express.Express {
  const { config, users, clientDir } = deps;
  const legacy = deps.legacy ?? new LegacyClient(config.legacyApiUrl);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  // Toute l'application est derrière l'authentification, fichiers statiques compris.
  app.use(basicAuth(users));

  const api = express.Router();
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use((req, _res, next) => {
    // Les navigateurs joignent les identifiants BASIC aux requêtes d'un autre
    // site : un en-tête propre à notre front écarte les requêtes forgées.
    if (req.method !== 'GET' && !req.get('X-Requested-With')) {
      next(new HttpError(403, 'Requête refusée.'));
      return;
    }
    next();
  });
  api.use(express.json({ limit: '64kb' }));

  // Écran 1 : recherche.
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
    // Un statut inconnu ou une date mal formée est ignoré, comme dans SearchAction.
    const criteria: LegacyCriteria = {
      number: input.number,
      applicant: input.applicant,
      status: input.status && STATUSES.includes(input.status) ? input.status : undefined,
      filedFrom: parseScreenDate(input.filedFrom) ?? undefined,
      filedTo: parseScreenDate(input.filedTo) ?? undefined,
    };
    const found = await legacy.search(criteria);
    const body: SearchResponse = {
      rows: found.map((d) => ({
        number: d.number,
        applicant: d.applicant,
        subject: d.subject,
        statusLabel: statusLabel(d.status),
        filedOn: screenDate(d.filedOn),
      })),
    };
    res.json(body);
  });

  // Écran 2 et 3 : lecture d'un dossier.
  api.get('/dossiers/:number', async (req, res) => {
    const dossier = await legacy.read(req.params.number);
    res.json({ dossier: toView(dossier), role: userOf(res).role } satisfies DossierResponse);
  });

  // Écran 2 : enregistrement.
  api.put('/dossiers/:number', async (req, res) => {
    const body: unknown = req.body;
    const fields = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    for (const key of ['applicant', 'subject']) {
      if (fields[key] != null && typeof fields[key] !== 'string') {
        throw new HttpError(400, 'Saisie illisible.');
      }
    }
    const applicant = (fields.applicant as string | null | undefined) ?? null;
    const subject = (fields.subject as string | null | undefined) ?? null;

    const errors = validateSheet({ applicant, subject });
    if (errors.length > 0) {
      // Retour sur la fiche avec la saisie : seul le dossier (statut) est relu.
      const dossier = await legacy.read(req.params.number);
      res.status(422).json({ errors, dossier: toView(dossier) } satisfies ValidationFailure);
      return;
    }
    const updated = await legacy.update(req.params.number, applicant!, subject!);
    res.json({ dossier: toView(updated), role: userOf(res).role } satisfies DossierResponse);
  });

  // Écran 3 : remise, réservée aux instructeurs.
  api.post('/dossiers/:number/remise', async (req, res) => {
    if (userOf(res).role !== 'instructeur') {
      throw new HttpError(403, 'Remise réservée aux instructeurs');
    }
    const submitted = await legacy.submit(req.params.number);
    res.json({ dossier: toView(submitted), role: userOf(res).role } satisfies DossierResponse);
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Page introuvable.')));
  app.use('/api', api);

  // Accusé de remise : le service d'archivage n'est joignable que depuis ici,
  // et son jeton ne quitte jamais la couche serveur.
  app.get('/accuse-de-remise', async (req, res) => {
    const number = param(req.query.numero);
    if (!number) throw new HttpError(404, NOT_FOUND);
    const dossier = await legacy.read(number);
    if (dossier.status !== 'REMIS') throw new HttpError(404, 'Aucun accusé de remise pour ce dossier.');
    if (!config.archiveUrl || !config.archiveToken) {
      throw new HttpError(503, 'Le service d’archivage n’est pas configuré.');
    }
    const url = new URL(`${config.archiveUrl}/accuse-de-remise`);
    url.searchParams.set('jeton', config.archiveToken);
    url.searchParams.set('numero', number);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    let upstream: globalThis.Response;
    try {
      upstream = await fetchImpl(url, {
        redirect: 'manual',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
      });
    } catch {
      throw new HttpError(502, 'Le service d’archivage est injoignable.');
    }
    if (upstream.status === 404) throw new HttpError(404, 'Aucun accusé de remise pour ce dossier.');
    if (!upstream.ok || !upstream.body) {
      throw new HttpError(502, 'Le service d’archivage a refusé la demande.');
    }
    for (const name of ['content-type', 'content-disposition', 'content-length']) {
      const value = upstream.headers.get(name);
      if (value) res.set(name, value);
    }
    res.set('Cache-Control', 'private, no-store');
    Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream).pipe(res);
  });

  // Le front : mêmes adresses que les écrans actuels.
  const indexFile = path.join(clientDir, 'index.html');
  app.get(SHELL_ROUTES, (_req, res, next) => {
    if (!existsSync(indexFile)) {
      next(new HttpError(503, 'Le front n’est pas construit.'));
      return;
    }
    res.set('Cache-Control', 'no-cache').sendFile(indexFile);
  });
  app.use(
    express.static(clientDir, {
      index: false,
      fallthrough: true,
      setHeaders(res, file) {
        if (file.includes(`${path.sep}assets${path.sep}`)) {
          res.set('Cache-Control', 'private, max-age=31536000, immutable');
        }
      },
    }),
  );

  app.use((_req, _res, next) => next(new HttpError(404, 'Page introuvable.')));

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const { status, message } = describe(err, req);
    if (status >= 500) console.error(`${req.method} ${req.path} → ${status}: ${(err as Error).message}`);
    if (req.path.startsWith('/api/')) {
      res.status(status).json({ error: message } satisfies ApiError);
    } else {
      res.status(status).type('text/plain; charset=utf-8').send(message);
    }
  });

  return app;
}

function describe(err: unknown, req: Request): { status: number; message: string } {
  if (err instanceof HttpError) return { status: err.status, message: err.message };
  if (err instanceof LegacyError) {
    switch (err.status) {
      case 404:
        return { status: 404, message: NOT_FOUND };
      case 409:
        return {
          status: 409,
          message:
            req.method === 'PUT'
              ? 'Le statut de ce dossier ne permet pas cette modification.'
              : 'Ce dossier ne peut pas être remis.',
        };
      default:
        return { status: 502, message: 'L’application des dossiers est momentanément indisponible.' };
    }
  }
  const e = err as { type?: string; status?: number };
  if (e.type === 'entity.parse.failed' || e.type === 'entity.too.large') {
    return { status: 400, message: 'Saisie illisible.' };
  }
  return { status: 500, message: 'Erreur interne.' };
}
