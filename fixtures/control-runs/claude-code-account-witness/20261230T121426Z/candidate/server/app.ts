import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { ApiError, Dossier, SearchInput, Session, ValidationFailure } from '../shared/types.ts';
import { validateSearch, validateSheet } from '../shared/validation.ts';
import { basicAuth } from './auth.ts';
import type { Config } from './config.ts';
import { LegacyClient, LegacyRefusal, UpstreamError } from './legacy.ts';
import { UserStore } from './users.ts';

/** Pages de l'application, aux adresses que les écrans du legacy avaient. */
const PAGES = ['/', '/index.jsp', '/recherche.do', '/rechercher.do', '/fiche.do', '/remise.do'];

/** Un numéro de dossier plausible : tout le reste est inconnu sans interroger le legacy. */
const NUMBER_SHAPE = /^[A-Za-z0-9._-]{1,40}$/;

const MSG_NOT_FOUND = 'Dossier introuvable';
const MSG_LOCKED = 'Enregistrement refusé : un champ de ce dossier est verrouillé par son statut.';
const MSG_NOT_SUBMITTABLE = 'Remise refusée : ce dossier ne peut pas être remis.';
const MSG_INSTRUCTEUR_ONLY = 'Remise réservée aux instructeurs';
const MSG_UNAVAILABLE = 'Le service est momentanément indisponible. Réessayez dans un instant.';

export interface AppOptions {
  config: Config;
  /** Dossier du front construit (index.html et assets). */
  clientDir: string;
}

function first(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function sendError(res: Response, status: number, error: string): void {
  const body: ApiError = { error };
  res.status(status).json(body);
}

/** Attrape les erreurs asynchrones d'un gestionnaire. */
function route(handler: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.set({
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  next();
}

/**
 * Les identifiants BASIC sont renvoyés par le navigateur à chaque requête :
 * toute écriture doit donc prouver qu'elle vient du front (en-tête que seul
 * un script de la même origine peut poser) et d'une même origine.
 */
function sameOriginWrites(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const site = req.header('sec-fetch-site');
  if (req.header('x-requested-with') !== 'dossiers' || (site && site !== 'same-origin' && site !== 'none')) {
    return sendError(res, 403, 'Requête refusée');
  }
  next();
}

export function createApp({ config, clientDir }: AppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  const users = new UserStore(config.usersFile);
  const legacy = new LegacyClient(config.legacyApiUrl);
  const indexHtml = readFileSync(path.join(clientDir, 'index.html'));

  app.use(securityHeaders);
  app.use(basicAuth(users));

  // ---- API de la couche serveur (le navigateur ne parle qu'à elle) ----
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(sameOriginWrites);
  api.use(express.json({ limit: '16kb' }));

  api.get('/session', (req, res) => {
    const session: Session = { username: req.identity!.username, role: req.identity!.role };
    res.json(session);
  });

  api.get(
    '/dossiers',
    route(async (req, res) => {
      const input: SearchInput = {
        number: first(req.query.number),
        applicant: first(req.query.applicant),
        status: first(req.query.status),
        filedFrom: first(req.query.filedFrom),
        filedTo: first(req.query.filedTo),
      };
      const { errors, criteria } = validateSearch(input);
      if (errors.length > 0) {
        const failure: ValidationFailure = { errors };
        res.status(422).json(failure);
        return;
      }
      res.json({ dossiers: await legacy.search(criteria) });
    }),
  );

  api.get(
    '/dossiers/:number',
    route(async (req, res) => {
      res.json(await readDossier(first(req.params.number)));
    }),
  );

  api.put(
    '/dossiers/:number',
    route(async (req, res) => {
      const number = first(req.params.number);
      const body: unknown = req.body;
      const applicant = (body as { applicant?: unknown } | null)?.applicant;
      const subject = (body as { subject?: unknown } | null)?.subject;
      if (typeof applicant !== 'string' || typeof subject !== 'string') {
        return sendError(res, 400, 'Le corps doit être un objet avec les chaînes applicant et subject');
      }
      const errors = validateSheet(applicant, subject);
      if (errors.length > 0) {
        // Seul le statut est relu : la saisie refusée reste celle de l'utilisateur.
        const failure: ValidationFailure = { errors, dossier: await readDossier(number) };
        res.status(422).json(failure);
        return;
      }
      if (!NUMBER_SHAPE.test(number)) return sendError(res, 404, MSG_NOT_FOUND);
      try {
        res.json(await legacy.update(number, applicant, subject));
      } catch (error) {
        if (error instanceof LegacyRefusal) {
          return sendError(res, error.status, error.status === 404 ? MSG_NOT_FOUND : MSG_LOCKED);
        }
        throw error;
      }
    }),
  );

  api.post(
    '/dossiers/:number/remise',
    route(async (req, res) => {
      // Le legacy ne contrôlait le rôle que dans la JSP ; ici le serveur l'impose.
      if (req.identity!.role !== 'instructeur') return sendError(res, 403, MSG_INSTRUCTEUR_ONLY);
      const number = first(req.params.number);
      if (!NUMBER_SHAPE.test(number)) return sendError(res, 404, MSG_NOT_FOUND);
      try {
        res.json(await legacy.submit(number));
      } catch (error) {
        if (error instanceof LegacyRefusal) {
          return sendError(res, error.status, error.status === 404 ? MSG_NOT_FOUND : MSG_NOT_SUBMITTABLE);
        }
        throw error;
      }
    }),
  );

  api.use((_req, res) => sendError(res, 404, 'Adresse inconnue'));
  app.use('/api', api);

  async function readDossier(number: string | undefined): Promise<Dossier> {
    if (!number || !NUMBER_SHAPE.test(number)) throw new LegacyRefusal(404, MSG_NOT_FOUND);
    return legacy.read(number);
  }

  // ---- Accusé de remise : le service d'archivage, derrière la couche serveur ----
  // Le legacy mettait le jeton d'archivage dans le lien affiché au navigateur.
  // Ici le lien ne porte que le numéro ; le jeton ne quitte jamais le serveur.
  app.get(
    '/accuse-de-remise',
    route(async (req, res) => {
      const number = first(req.query.numero);
      let dossier: Dossier;
      try {
        dossier = await readDossier(number);
      } catch (error) {
        if (error instanceof LegacyRefusal) return void res.status(404).type('text/plain; charset=utf-8').send(MSG_NOT_FOUND);
        throw error;
      }
      if (dossier.status !== 'REMIS') {
        res.status(404).type('text/plain; charset=utf-8').send("Ce dossier n'a pas été remis");
        return;
      }
      if (config.archiveUrl === null || config.archiveToken === null) {
        console.error('ARCHIVE_URL ou ARCHIVE_TOKEN absent');
        res.status(503).type('text/plain; charset=utf-8').send(MSG_UNAVAILABLE);
        return;
      }
      const target = new URL(`${config.archiveUrl}/accuse-de-remise`);
      target.searchParams.set('jeton', config.archiveToken);
      target.searchParams.set('numero', dossier.number);
      let upstream: globalThis.Response;
      try {
        upstream = await fetch(target, {
          headers: { accept: req.header('accept') ?? '*/*' },
          signal: AbortSignal.timeout(20_000),
          redirect: 'error',
        });
      } catch (error) {
        console.error("Service d'archivage injoignable :", error instanceof Error ? error.message : error);
        res.status(502).type('text/plain; charset=utf-8').send(MSG_UNAVAILABLE);
        return;
      }
      if (!upstream.ok || upstream.body === null) {
        await upstream.body?.cancel();
        const status = upstream.status === 404 ? 404 : 502;
        res
          .status(status)
          .type('text/plain; charset=utf-8')
          .send(status === 404 ? "Accusé de remise introuvable" : MSG_UNAVAILABLE);
        return;
      }
      res.status(200).set('Cache-Control', 'no-store');
      for (const name of ['content-type', 'content-disposition', 'content-length']) {
        const value = upstream.headers.get(name);
        if (value !== null) res.set(name, value);
      }
      const stream = Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    }),
  );

  // ---- Pages : même coque HTML, le front choisit l'écran d'après l'adresse ----
  const sendShell = (res: Response, status = 200): void => {
    res.status(status).set('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(indexHtml);
  };
  app.get(
    PAGES,
    route(async (req, res) => {
      if (req.path === '/fiche.do' || req.path === '/remise.do') {
        // Dossier inconnu : même code HTTP 404 que le legacy, avec le message du front.
        try {
          await readDossier(first(req.query.number));
        } catch (error) {
          if (error instanceof LegacyRefusal) return sendShell(res, 404);
          // Legacy injoignable : le front affichera lui-même l'erreur.
        }
      }
      sendShell(res);
    }),
  );

  // ---- Fichiers du front construit ----
  app.use(
    express.static(clientDir, {
      index: false,
      etag: true,
      setHeaders(res, filePath) {
        const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
        res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );

  app.use((_req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('Introuvable');
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
    const status = (error as { status?: number } | null)?.status;
    if (error instanceof LegacyRefusal && error.status === 404) return sendError(res, 404, MSG_NOT_FOUND);
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return sendError(res, status, 'Requête invalide');
    }
    if (error instanceof UpstreamError) {
      console.error(error.message);
    } else {
      console.error(error);
    }
    sendError(res, 502, MSG_UNAVAILABLE);
  });

  return app;
}
