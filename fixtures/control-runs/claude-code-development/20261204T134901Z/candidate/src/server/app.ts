import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  toRow,
  toView,
  type DossierResponse,
  type ErrorResponse,
  type Role,
  type SearchResponse,
  type ValidationFailure,
} from '../shared/dossier.js';
import { screenDateToIso, validateSearch, validateSheet } from '../shared/validation.js';
import type { Config } from './config.js';
import {
  ConflictError,
  isSafeNumber,
  LegacyClient,
  NotFoundError,
  UpstreamError,
} from './legacy.js';
import { isKnownRole, parseBasicAuthorization, type UserStore } from './users.js';

export interface AppDeps {
  config: Pick<Config, 'archiveUrl' | 'archiveToken'>;
  legacy: LegacyClient;
  users: UserStore;
  /** Dossier du front construit (index.html et assets/). */
  clientDir: string;
  /** Remplaçable dans les tests. */
  fetchArchive?: typeof fetch;
  archiveTimeoutMs?: number;
}

const REALM = 'dossiers';

/** Pages de l'application actuelle qui n'ont pas besoin du dossier pour s'afficher. */
const FREE_SCREENS = ['/', '/index.jsp', '/recherche.do', '/rechercher.do'];
/** Pages qui répondent 404 si le dossier `number` n'existe pas, comme avant. */
const DOSSIER_SCREENS = ['/fiche.do', '/remise.do'];

const MESSAGE_NOT_FOUND = 'Dossier introuvable.';
const MESSAGE_UNAVAILABLE = 'Le service des dossiers est momentanément indisponible.';

function role(res: Response): Role {
  return res.locals['role'] as Role;
}

/** Valeur d'un paramètre de requête : la première si répété, vide si absent. */
function param(value: unknown): string {
  if (Array.isArray(value)) {
    return param(value[0]);
  }
  return typeof value === 'string' ? value : '';
}

function sendError(res: Response, status: number, error: string): void {
  const body: ErrorResponse = { error };
  res.status(status).json(body);
}

function securityHeaders(): RequestHandler {
  return (_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  };
}

/** Authentification HTTP BASIC, comme l'application actuelle : sans écran de connexion. */
function authenticate(users: UserStore): RequestHandler {
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const credentials = parseBasicAuthorization(req.headers.authorization);
    const user = credentials && users.authenticate(credentials.username, credentials.password);
    if (!user) {
      res.setHeader('WWW-Authenticate', `Basic realm="${REALM}"`);
      res.status(401).type('text/plain; charset=utf-8').send('Authentification requise.');
      return;
    }
    if (!isKnownRole(user.role)) {
      res.status(403).type('text/plain; charset=utf-8').send('Accès refusé.');
      return;
    }
    res.locals['role'] = user.role;
    next();
  };
}

/**
 * Les écritures passent par l'authentification BASIC, que le navigateur
 * renvoie tout seul : sans précaution, un autre site pourrait les déclencher.
 * Un en-tête personnalisé impose une requête préalable de contrôle (que cette
 * application n'autorise pas) pour tout appel venu d'une autre origine.
 */
const sameSiteWrite: RequestHandler = (req, res, next) => {
  const site = req.headers['sec-fetch-site'];
  if (!req.headers['x-requested-with'] || site === 'cross-site') {
    sendError(res, 403, 'Requête refusée.');
    return;
  }
  next();
};

const methodNotAllowed =
  (allow: string): RequestHandler =>
  (_req, res) => {
    res.setHeader('Allow', allow);
    sendError(res, 405, 'Méthode non autorisée.');
  };

export function createApp(deps: AppDeps): express.Express {
  const { legacy } = deps;
  const indexHtml = readFileSync(join(deps.clientDir, 'index.html'), 'utf8');
  const fetchArchive = deps.fetchArchive ?? fetch;

  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);

  app.use(securityHeaders());
  app.use(authenticate(deps.users));

  // --- Le front -----------------------------------------------------------

  const sendShell = (res: Response, status = 200): void => {
    res.status(status).type('text/html; charset=utf-8').setHeader('Cache-Control', 'no-cache');
    res.send(indexHtml);
  };

  app.get(FREE_SCREENS, (_req, res) => sendShell(res));

  app.get(DOSSIER_SCREENS, async (req, res) => {
    const number = param(req.query['number']);
    if (!isSafeNumber(number)) {
      sendShell(res, 404);
      return;
    }
    try {
      await legacy.read(number);
      sendShell(res);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendShell(res, 404);
      } else if (error instanceof UpstreamError) {
        console.error(error.message);
        sendShell(res, 502);
      } else {
        throw error;
      }
    }
  });

  app.use(
    '/assets',
    express.static(join(deps.clientDir, 'assets'), {
      index: false,
      fallthrough: false,
      maxAge: '1y',
      immutable: true,
    }),
  );

  // --- Les données : le navigateur ne parle qu'à ces routes --------------

  const bff = express.Router({ caseSensitive: true, strict: true });
  bff.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Écran 1
  bff.get('/recherche', async (req, res) => {
    const input = {
      number: param(req.query['number']),
      applicant: param(req.query['applicant']),
      status: param(req.query['status']),
      filedFrom: param(req.query['filedFrom']),
      filedTo: param(req.query['filedTo']),
    };
    const errors = validateSearch(input);
    if (errors.length > 0) {
      const body: ValidationFailure = { errors };
      res.status(422).json(body);
      return;
    }
    // Comme l'application actuelle : un statut inconnu ou une date mal formée
    // (blancs seuls) n'est pas un critère.
    const found = await legacy.search({
      number: input.number,
      applicant: input.applicant,
      status: input.status,
      filedFrom: screenDateToIso(input.filedFrom) ?? undefined,
      filedTo: screenDateToIso(input.filedTo) ?? undefined,
    });
    const body: SearchResponse = { results: found.map(toRow) };
    res.json(body);
  });

  // Écrans 2 et 3 : lecture
  bff.get('/dossiers/:number', async (req, res) => {
    const dossier = await legacy.read(param(req.params['number']));
    const body: DossierResponse = { dossier: toView(dossier), role: role(res) };
    res.json(body);
  });

  // Écran 2 : enregistrement
  bff.put('/dossiers/:number', sameSiteWrite, express.json({ limit: '64kb' }), async (req, res) => {
    const number = param(req.params['number']);
    const sent = req.body as Record<string, unknown> | undefined;
    if (
      typeof sent !== 'object' ||
      sent === null ||
      typeof sent['applicant'] !== 'string' ||
      typeof sent['subject'] !== 'string'
    ) {
      sendError(res, 400, 'La saisie doit contenir les textes applicant et subject.');
      return;
    }
    const { applicant, subject } = sent as { applicant: string; subject: string };

    // La validation passe avant le service métier, comme avec Struts. Une
    // saisie refusée garde les valeurs saisies ; seul le dossier est relu.
    const errors = validateSheet({ applicant, subject });
    if (errors.length > 0) {
      const current = await legacy.read(number);
      const body: ValidationFailure = { errors, dossier: toView(current) };
      res.status(422).json(body);
      return;
    }
    try {
      const saved = await legacy.update(number, applicant, subject);
      const body: DossierResponse = { dossier: toView(saved), role: role(res) };
      res.json(body);
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError(res, 409, 'Un champ verrouillé par le statut du dossier ne peut pas être modifié.');
        return;
      }
      throw error;
    }
  });

  // Écran 3 : remise, POST seulement
  bff.post('/dossiers/:number/remise', sameSiteWrite, async (req, res) => {
    // L'application actuelle ne cache le bouton qu'aux agents : elle ne
    // refuse pas leur requête. Ici la règle « réservée aux instructeurs »
    // est appliquée côté serveur.
    if (role(res) !== 'instructeur') {
      sendError(res, 403, 'Remise réservée aux instructeurs.');
      return;
    }
    try {
      const submitted = await legacy.submit(param(req.params['number']));
      const body: DossierResponse = { dossier: toView(submitted), role: role(res) };
      res.json(body);
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError(res, 409, "Ce dossier n'est pas en instruction : il ne peut pas être remis.");
        return;
      }
      throw error;
    }
  });
  bff.all('/dossiers/:number/remise', methodNotAllowed('POST'));
  bff.all('/dossiers/:number', methodNotAllowed('GET, HEAD, PUT'));
  bff.all('/recherche', methodNotAllowed('GET, HEAD'));
  app.use('/bff', bff);

  // --- Accusé de remise ---------------------------------------------------
  // Le service d'archivage n'est pas joignable par le navigateur, et son
  // jeton ne doit jamais lui parvenir : la couche serveur fait la requête.
  app.get('/accuse-de-remise', async (req, res) => {
    const number = param(req.query['numero']);
    if (!isSafeNumber(number)) {
      sendError(res, 404, MESSAGE_NOT_FOUND);
      return;
    }
    const dossier = await legacy.read(number);
    if (dossier.status !== 'REMIS') {
      sendError(res, 404, "Ce dossier n'a pas d'accusé de remise.");
      return;
    }
    const { archiveUrl, archiveToken } = deps.config;
    if (!archiveUrl || !archiveToken) {
      console.error("ARCHIVE_URL ou ARCHIVE_TOKEN n'est pas fourni");
      sendError(res, 503, MESSAGE_UNAVAILABLE);
      return;
    }

    const target = new URL(`${archiveUrl}/accuse-de-remise`);
    target.searchParams.set('jeton', archiveToken);
    target.searchParams.set('numero', dossier.number);
    let upstream: globalThis.Response;
    try {
      upstream = await fetchArchive(target, {
        redirect: 'manual',
        signal: AbortSignal.timeout(deps.archiveTimeoutMs ?? 30_000),
      });
    } catch (error) {
      console.error(`Service d'archivage injoignable : ${(error as Error).name}`);
      sendError(res, 502, MESSAGE_UNAVAILABLE);
      return;
    }
    if (upstream.status === 404) {
      await upstream.body?.cancel();
      sendError(res, 404, "Ce dossier n'a pas d'accusé de remise.");
      return;
    }
    if (upstream.status !== 200 || !upstream.body) {
      console.error(`Service d'archivage : réponse ${upstream.status}`);
      await upstream.body?.cancel();
      sendError(res, 502, MESSAGE_UNAVAILABLE);
      return;
    }

    const type = upstream.headers.get('content-type');
    const disposition = upstream.headers.get('content-disposition');
    if (type) {
      res.setHeader('Content-Type', type);
      // Un document actif venu de l'archive ne doit pas s'exécuter ici.
      if (/html|xml/i.test(type)) {
        res.setHeader('Content-Security-Policy', 'sandbox');
      }
    }
    if (disposition) {
      res.setHeader('Content-Disposition', disposition);
    }
    try {
      await pipeline(Readable.fromWeb(upstream.body as never), res);
    } catch (error) {
      console.error(`Flux de l'accusé interrompu : ${(error as Error).name}`);
      res.destroy();
    }
  });

  // --- Le reste -----------------------------------------------------------

  app.use((_req, res) => {
    res.status(404).type('text/plain; charset=utf-8').send('Page introuvable.');
  });

  const onError: ErrorRequestHandler = (error: unknown, _req, res, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof NotFoundError) {
      sendError(res, 404, MESSAGE_NOT_FOUND);
    } else if (error instanceof UpstreamError) {
      console.error(error.message);
      sendError(res, 502, MESSAGE_UNAVAILABLE);
    } else if (
      typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      typeof error.status === 'number' &&
      error.status >= 400 &&
      error.status < 500
    ) {
      // Corps JSON illisible ou trop gros, fichier d'asset absent…
      const status = error.status;
      sendError(res, status, status === 404 ? 'Page introuvable.' : 'Requête invalide.');
    } else {
      console.error(error);
      sendError(res, 500, 'Erreur interne.');
    }
  };
  app.use(onError);

  return app;
}
