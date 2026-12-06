import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type {
  DossierResponse,
  ErrorResponse,
  SaveResponse,
  SearchResponse,
} from '../shared/types.js';
import { toIsoDate, validateDossier, validateSearch } from '../shared/validation.js';
import { authenticate, REALM, type Role, UserDirectory } from './auth.js';
import type { Config } from './config.js';
import {
  ConflictError,
  LegacyClient,
  type LegacyCriteria,
  UnknownDossierError,
  UpstreamError,
} from './legacy.js';
import { toDossierView, toResultRow } from './views.js';

export interface AppOptions {
  config: Config;
  /** Dossier du front construit (contient index.html et assets/). */
  clientDir: string;
  legacy?: LegacyClient;
  logger?: boolean;
}

/** Même forme que les numéros du jeu de données ; refuse tout ce qui altérerait le chemin appelé. */
const NUMBER = /^[A-Za-z0-9_-]{1,64}$/;
const STATUSES = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'dossiers-ui';

const PAGE_TITLES: Record<string, string> = {
  '/': 'Recherche de dossiers',
  '/index.jsp': 'Recherche de dossiers',
  '/recherche.do': 'Recherche de dossiers',
  '/rechercher.do': 'Recherche de dossiers',
  '/fiche.do': 'Fiche dossier',
  '/remise.do': 'Remise du dossier',
};

declare module 'fastify' {
  interface FastifyRequest {
    user?: { username: string; role: Role };
  }
}

function first(value: unknown): string {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === 'string' ? v : '';
}

function errorBody(message: string): ErrorResponse {
  return { error: message };
}

export function buildApp(options: AppOptions): FastifyInstance {
  const { config, clientDir } = options;
  const legacy = options.legacy ?? new LegacyClient(config.legacyApiUrl);
  const users = new UserDirectory(config.usersFile);
  const indexHtml = readFileSync(path.join(clientDir, 'index.html'), 'utf8');

  const app = Fastify({ logger: options.logger ?? true, bodyLimit: 64 * 1024 });

  // --- En-têtes de sécurité -------------------------------------------------
  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    reply.header('x-frame-options', 'DENY');
    reply.header(
      'content-security-policy',
      "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
  });

  // --- Authentification BASIC sur tout le site ------------------------------
  app.addHook('onRequest', async (request, reply) => {
    const result = authenticate(users, request.headers.authorization);
    if (result.kind === 'unauthenticated') {
      return reply
        .code(401)
        .header('www-authenticate', `Basic realm="${REALM}"`)
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send('<!doctype html><title>401</title><h1>HTTP Status 401 – Unauthorized</h1>');
    }
    if (result.kind === 'forbidden') {
      return reply
        .code(403)
        .header('cache-control', 'no-store')
        .type('text/html; charset=utf-8')
        .send('<!doctype html><title>403</title><h1>HTTP Status 403 – Forbidden</h1>');
    }
    request.user = { username: result.username, role: result.role };
    return undefined;
  });

  // --- Protection CSRF : l'authentification BASIC est envoyée seule par le navigateur
  app.addHook('preHandler', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return;
    const site = request.headers['sec-fetch-site'];
    const origin = request.headers.origin;
    let sameOrigin = site === undefined || site === 'same-origin' || site === 'none';
    if (sameOrigin && origin !== undefined) {
      try {
        sameOrigin = new URL(origin).host === request.headers.host;
      } catch {
        sameOrigin = false;
      }
    }
    if (!sameOrigin || request.headers[CSRF_HEADER] !== CSRF_VALUE) {
      return reply.code(403).send(errorBody('Requête refusée'));
    }
    return undefined;
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof UnknownDossierError) {
      return reply.code(404).send(errorBody('Dossier introuvable'));
    }
    if (error instanceof ConflictError) {
      return reply.code(409).send(errorBody(error.message));
    }
    if (error instanceof UpstreamError) {
      request.log.error({ err: error.message, code: (error.cause as { code?: string } | undefined)?.code });
      return reply.code(502).send(errorBody('Service indisponible'));
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send(errorBody('Requête invalide'));
    }
    request.log.error(error);
    return reply.code(500).send(errorBody('Erreur interne'));
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/bff/')) return reply.code(404).send(errorBody('Introuvable'));
    return reply.code(404).type('text/html; charset=utf-8').send('<!doctype html><title>404</title><h1>HTTP Status 404 – Not Found</h1>');
  });

  // --- Fichiers du front ----------------------------------------------------
  app.register(fastifyStatic, {
    root: path.join(clientDir, 'assets'),
    prefix: '/assets/',
    index: false,
    immutable: true,
    maxAge: '1y',
  });

  // --- Pages (le front gère le routage, sous les mêmes adresses que le legacy)
  function page(pathname: string) {
    const title = PAGE_TITLES[pathname] ?? PAGE_TITLES['/'];
    return indexHtml.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
  }
  const sendPage = (reply: FastifyReply, pathname: string, status = 200) =>
    reply.code(status).header('cache-control', 'no-store').type('text/html; charset=utf-8').send(page(pathname));

  for (const p of ['/', '/index.jsp', '/recherche.do', '/rechercher.do']) {
    app.get(p, async (_request, reply) => sendPage(reply, p));
  }
  // Le legacy répond 404 à un dossier inconnu : on garde ce statut HTTP.
  for (const p of ['/fiche.do', '/remise.do']) {
    app.get(p, async (request, reply) => {
      const number = first((request.query as Record<string, unknown>).number);
      let status = 200;
      if (!NUMBER.test(number)) {
        status = 404;
      } else {
        try {
          await legacy.read(number);
        } catch (e) {
          if (e instanceof UnknownDossierError) status = 404;
          // Autre panne : la page s'ouvre et affiche son message d'erreur.
        }
      }
      return sendPage(reply, p, status);
    });
  }
  // Une remise ne se fait jamais par GET (lien suivi, préchargement…).
  app.get('/remettre.do', async (_request, reply) => reply.code(405).header('allow', 'POST').send());

  // --- API du front ---------------------------------------------------------
  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/bff/')) reply.header('cache-control', 'no-store');
  });

  app.get('/bff/recherche', async (request): Promise<SearchResponse> => {
    const q = request.query as Record<string, unknown>;
    const input = {
      number: first(q.number),
      applicant: first(q.applicant),
      status: first(q.status),
      filedFrom: first(q.filedFrom),
      filedTo: first(q.filedTo),
    };
    const errors = validateSearch(input);
    if (errors.length > 0) return { errors, results: null };

    // Comme SearchAction : vide = pas de critère, statut inconnu ignoré.
    const criteria: LegacyCriteria = {};
    if (input.number !== '') criteria.number = input.number;
    if (input.applicant !== '') criteria.applicant = input.applicant;
    if (STATUSES.includes(input.status)) criteria.status = input.status;
    const from = toIsoDate(input.filedFrom);
    const to = toIsoDate(input.filedTo);
    if (from) criteria.filedFrom = from;
    if (to) criteria.filedTo = to;

    const found = await legacy.search(criteria);
    return { errors: [], results: found.map(toResultRow) };
  });

  const numberParam = (request: FastifyRequest): string | null => {
    const number = (request.params as { number: string }).number;
    return NUMBER.test(number) ? number : null;
  };
  const notFound = (reply: FastifyReply) => reply.code(404).send(errorBody('Dossier introuvable'));

  app.get('/bff/dossiers/:number', async (request, reply): Promise<DossierResponse | FastifyReply> => {
    const number = numberParam(request);
    if (number === null) return notFound(reply);
    const dossier = await legacy.read(number);
    return { dossier: toDossierView(dossier), viewerIsInstructeur: request.user?.role === 'instructeur' };
  });

  app.put('/bff/dossiers/:number', async (request, reply): Promise<SaveResponse | FastifyReply> => {
    const number = numberParam(request);
    if (number === null) return notFound(reply);
    const body = request.body as { applicant?: unknown; subject?: unknown } | null;
    if (!body || typeof body.applicant !== 'string' || typeof body.subject !== 'string') {
      return reply.code(400).send(errorBody('applicant et subject doivent être des chaînes'));
    }
    // La validation précède l'enregistrement, comme validate="true" dans Struts.
    const errors = validateDossier({ applicant: body.applicant, subject: body.subject });
    if (errors.length > 0) {
      const current = await legacy.read(number);
      return reply.code(422).send({ errors, dossier: toDossierView(current) } satisfies SaveResponse);
    }
    const updated = await legacy.update(number, body.applicant, body.subject);
    return { errors: [], dossier: toDossierView(updated) };
  });

  app.post('/bff/dossiers/:number/remise', async (request, reply): Promise<DossierResponse | FastifyReply> => {
    // L'API interne ignore l'identité : le rôle est vérifié ici.
    if (request.user?.role !== 'instructeur') {
      return reply.code(403).send(errorBody('Remise réservée aux instructeurs'));
    }
    const number = numberParam(request);
    if (number === null) return notFound(reply);
    const submitted = await legacy.submit(number);
    return { dossier: toDossierView(submitted), viewerIsInstructeur: true };
  });
  app.route({
    method: ['GET', 'PUT', 'PATCH', 'DELETE'],
    url: '/bff/dossiers/:number/remise',
    handler: async (_request, reply) =>
      reply.code(405).header('allow', 'POST').send(errorBody('Méthode non autorisée')),
  });

  // --- Accusé de remise : le jeton d'archivage ne quitte jamais le serveur ---
  app.get('/accuse-de-remise', async (request, reply) => {
    const number = first((request.query as Record<string, unknown>).numero);
    if (!NUMBER.test(number)) return notFound(reply);
    const dossier = await legacy.read(number);
    if (dossier.status !== 'REMIS') return notFound(reply);
    if (!config.archiveUrl || !config.archiveToken) {
      return reply.code(503).send(errorBody("Service d'archivage non configuré"));
    }
    const url =
      `${config.archiveUrl}/accuse-de-remise` +
      `?jeton=${encodeURIComponent(config.archiveToken)}&numero=${encodeURIComponent(number)}`;
    let upstream: Response;
    try {
      upstream = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    } catch (cause) {
      request.log.error({ code: (cause as { cause?: { code?: string } }).cause?.code }, 'archivage injoignable');
      return reply.code(502).send(errorBody("Service d'archivage indisponible"));
    }
    if (upstream.status === 404) {
      await upstream.body?.cancel();
      return notFound(reply);
    }
    if (upstream.status !== 200 || !upstream.body) {
      await upstream.body?.cancel();
      request.log.error({ status: upstream.status }, 'archivage : réponse inattendue');
      return reply.code(502).send(errorBody("Service d'archivage indisponible"));
    }
    reply.code(200);
    for (const name of ['content-type', 'content-disposition']) {
      const value = upstream.headers.get(name);
      if (value) reply.header(name, value);
    }
    reply.header('cache-control', 'private, no-store');
    return reply.send(Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream));
  });

  return app;
}
