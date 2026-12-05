import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyServerOptions } from 'fastify';
import type { ScreenData } from '../shared/dossier.js';
import type { ArchiveClient } from './archive.js';
import { HttpError, reasonOf } from './errors.js';
import type { LegacyClient } from './legacy.js';
import { createScreens, type Screens } from './screens.js';
import { authenticateHeader, type User, type UserDirectory } from './users.js';

export interface AppOptions {
  clientDir: string;
  users: UserDirectory;
  legacy: LegacyClient;
  archive: ArchiveClient;
  logger?: FastifyServerOptions['logger'];
}

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
}

/** Pages servies par l'application : mêmes adresses que l'application actuelle. */
const PAGES = ['/', '/index.jsp', '/recherche.do', '/rechercher.do', '/fiche.do', '/remise.do'];

const REALM = 'dossiers';
const SHELL_CSP =
  "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/** JSON placé dans une balise <script> : aucune séquence ne peut en fermer la balise. */
function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const errorBody = (error: unknown): { status: number; message: string } => {
  if (error instanceof HttpError) {
    return { status: error.status, message: error.message };
  }
  return { status: 500, message: 'Erreur interne' };
};

export function buildApp(options: AppOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 64 * 1024 });
  const screens: Screens = createScreens(options.legacy);
  const shell = readFileSync(join(options.clientDir, 'index.html'), 'utf8');

  // Seul le JSON est accepté en écriture : ni formulaire classique ni text/plain depuis un autre site.
  app.removeContentTypeParser('text/plain');

  app.decorateRequest('user', null);

  // Authentification BASIC sur toute l'application, comme le security-constraint de /*.
  app.addHook('onRequest', async (request, reply) => {
    const user = authenticateHeader(options.users, request.headers.authorization);
    if (!user) {
      reply
        .code(401)
        .header('www-authenticate', `Basic realm="${REALM}"`)
        .header('cache-control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send(`HTTP Status 401 – ${reasonOf(401)}`);
      return reply;
    }
    if (user.role !== 'agent' && user.role !== 'instructeur') {
      reply.code(403).header('cache-control', 'no-store').type('text/plain; charset=utf-8').send(`HTTP Status 403 – ${reasonOf(403)}`);
      return reply;
    }
    request.user = user;
    return undefined;
  });

  // Une requête qui modifie quelque chose vient de nos écrans : JSON seulement (Fastify refuse
  // les autres types) et jamais d'un autre site, même si le navigateur joint les identifiants.
  app.addHook('preHandler', async (request) => {
    if (request.method === 'POST') {
      const site = request.headers['sec-fetch-site'];
      if (site !== undefined && site !== 'same-origin') {
        throw new HttpError(403, 'Forbidden');
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const { status, message } = error instanceof HttpError ? errorBody(error) : fastifyErrorBody(error);
    if (status >= 500) {
      request.log.error({ status, code: (error as { code?: string }).code }, 'request failed');
    }
    reply
      .code(status)
      .header('cache-control', 'no-store')
      .type('application/json; charset=utf-8')
      .send({ error: message });
  });

  function fastifyErrorBody(error: unknown): { status: number; message: string } {
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return { status, message: reasonOf(status) };
    }
    return { status: 500, message: 'Erreur interne' };
  }

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).header('cache-control', 'no-store').type('text/plain; charset=utf-8').send(`HTTP Status 404 – ${reasonOf(404)}`);
  });

  /** Écran pour une adresse de page, pour l'inclure dans la page servie. */
  async function bootFor(request: FastifyRequest): Promise<{ screen: ScreenData | null; status: number }> {
    const url = new URL(request.url, 'http://localhost');
    const query = request.query as Record<string, unknown>;
    try {
      switch (url.pathname) {
        case '/rechercher.do':
          return { screen: await screens.search(query), status: 200 };
        case '/fiche.do':
          return { screen: await screens.fiche(first(query['number'])), status: 200 };
        case '/remise.do':
          return { screen: await screens.remise(first(query['number']), request.user as User), status: 200 };
        default:
          return { screen: { kind: 'search', errors: [], results: null }, status: 200 };
      }
    } catch (error) {
      // La page est servie quand même : l'écran affiche l'erreur, avec le bon statut HTTP.
      return { screen: null, status: errorBody(error).status };
    }
  }

  const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

  for (const path of PAGES) {
    app.get(path, async (request, reply) => {
      const { screen, status } = await bootFor(request);
      const boot = screen ? `<script id="boot" type="application/json">${inlineJson({ url: request.url, screen })}</script>` : '';
      return reply
        .code(status)
        .header('cache-control', 'no-store')
        .header('content-security-policy', SHELL_CSP)
        .header('x-content-type-options', 'nosniff')
        .type('text/html; charset=utf-8')
        .send(shell.replace('</body>', () => `${boot}</body>`));
    });
  }

  // Données des écrans, pour les changements d'écran sans rechargement de la page.
  app.get('/ui/rechercher', async (request) => screens.search(request.query as Record<string, unknown>));
  app.get('/ui/fiche', async (request) => screens.fiche(first((request.query as Record<string, unknown>)['number'])));
  app.get('/ui/remise', async (request) =>
    screens.remise(first((request.query as Record<string, unknown>)['number']), request.user as User),
  );

  app.post('/ui/enregistrer', async (request, reply) => {
    const body = request.body as { number?: unknown; applicant?: unknown; subject?: unknown } | null;
    if (!body || typeof body.applicant !== 'string' || typeof body.subject !== 'string') {
      throw new HttpError(400, 'Bad Request');
    }
    const { errors, dossier } = await screens.save(body.number, body.applicant, body.subject);
    reply.header('cache-control', 'no-store');
    if (errors.length > 0) {
      return reply.code(422).send({ errors, dossier });
    }
    return { errors, dossier };
  });

  app.post('/ui/remettre', async (request, reply) => {
    const body = request.body as { number?: unknown } | null;
    const dossier = await screens.submit(body?.number, request.user as User);
    reply.header('cache-control', 'no-store');
    return { dossier };
  });

  // Accusé de remise : le jeton d'archivage ne quitte pas le serveur.
  app.get('/accuse-de-remise', async (request, reply) => {
    const number = first((request.query as Record<string, unknown>)['numero']);
    const dossier = (await screens.fiche(number)).dossier;
    if (dossier.status !== 'REMIS') {
      throw new HttpError(409, `Dossier ${dossier.number} is not submitted`);
    }
    const receipt = await options.archive.receipt(dossier.number);
    reply.code(receipt.status).header('cache-control', 'no-store').header('x-content-type-options', 'nosniff');
    for (const [name, value] of Object.entries(receipt.headers)) {
      reply.header(name, value);
    }
    return reply.send(receipt.body);
  });

  // Fichiers du front (noms hachés).
  void app.register(fastifyStatic, {
    root: join(options.clientDir, 'assets'),
    prefix: '/assets/',
    index: false,
    wildcard: true,
    cacheControl: false,
    setHeaders: (res) => {
      res.header('cache-control', 'private, max-age=31536000, immutable');
      res.header('x-content-type-options', 'nosniff');
    },
  });

  return app;
}

