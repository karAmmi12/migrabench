import { readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';
import type {
  ErreursFiche,
  ErreursRecherche,
  ReponseDossier,
  ReponseOk,
  ReponseRecherche,
} from '../shared/contrat.js';
import { validerFiche, validerRecherche, type ValeursRecherche } from '../shared/validation.js';
import { ArchiveIndisponible, type ClientArchive } from './archive.js';
import {
  envoyer,
  envoyerErreurJson,
  envoyerJson,
  envoyerPageErreur,
  ErreurCorps,
  lireCorpsJson,
} from './http.js';
import { ErreurLegacy, numeroUtilisable, type ClientLegacy } from './legacy.js';
import { Annuaire, lireBasic, roleConnu, type Utilisateur } from './utilisateurs.js';
import { vueDossier } from './vues.js';

export interface Dependances {
  legacy: ClientLegacy;
  archive: ClientArchive;
  annuaire: Annuaire;
  /** Dossier du front construit (dist/client). */
  dossierClient: string;
  journal?: (ligne: string) => void;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

const CSP_ECRAN =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** Page de l'archivage : affichée telle quelle, sans script ni accès à notre origine. */
const CSP_ACCUSE = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";

/** Adresses des écrans (celles de l'application actuelle) : toutes servent la même page. */
const ECRANS_SANS_DOSSIER = new Set(['/', '/index.jsp', '/recherche.do', '/rechercher.do']);
const ECRANS_AVEC_DOSSIER = new Set(['/fiche.do', '/remise.do']);

interface FichierStatique {
  corps: Buffer;
  type: string;
  cache: string;
}

function chargerClient(dossier: string): { fichiers: Map<string, FichierStatique>; index: Buffer } {
  const fichiers = new Map<string, FichierStatique>();
  const parcourir = (repertoire: string): void => {
    for (const nom of readdirSync(repertoire)) {
      const chemin = join(repertoire, nom);
      if (statSync(chemin).isDirectory()) {
        parcourir(chemin);
        continue;
      }
      const url = '/' + chemin.slice(dossier.length + 1).split(sep).join('/');
      fichiers.set(url, {
        corps: readFileSync(chemin),
        type: TYPES[extname(nom).toLowerCase()] ?? 'application/octet-stream',
        cache: url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
    }
  };
  parcourir(dossier);
  const index = fichiers.get('/index.html');
  if (!index) throw new Error(`index.html introuvable dans ${dossier} : le front est-il construit (npm run build) ?`);
  fichiers.delete('/index.html');
  return { fichiers, index: index.corps };
}

function valeursRecherche(url: URL): ValeursRecherche {
  const lire = (nom: string) => url.searchParams.get(nom) ?? '';
  return {
    number: lire('number'),
    applicant: lire('applicant'),
    status: lire('status'),
    filedFrom: lire('filedFrom'),
    filedTo: lire('filedTo'),
  };
}

function dossierDeLAdresse(chemin: string): { numero: string; remise: boolean } | null {
  const m = /^\/api\/dossiers\/([^/]+?)(\/remise)?$/.exec(chemin);
  if (!m) return null;
  let numero: string;
  try {
    numero = decodeURIComponent(m[1]!);
  } catch {
    return { numero: '', remise: m[2] !== undefined };
  }
  return { numero, remise: m[2] !== undefined };
}

export function creerApplication(deps: Dependances): RequestListener {
  const { legacy, archive, annuaire } = deps;
  const { fichiers, index } = chargerClient(deps.dossierClient);
  const journal = deps.journal ?? ((ligne: string) => console.log(ligne));

  function authentifier(req: IncomingMessage, res: ServerResponse): Utilisateur | null {
    const identifiants = lireBasic(req.headers.authorization);
    const utilisateur = identifiants ? annuaire.verifier(identifiants.username, identifiants.motDePasse) : null;
    if (!utilisateur) {
      envoyerPageErreur(res, 401, undefined, { 'WWW-Authenticate': 'Basic realm="dossiers", charset="UTF-8"' });
      return null;
    }
    // Comme web.xml : seuls les rôles agent et instructeur entrent.
    if (!roleConnu(utilisateur.role)) {
      envoyerPageErreur(res, 403);
      return null;
    }
    return utilisateur;
  }

  function repondreErreurLegacy(res: ServerResponse, erreur: unknown, api: boolean): void {
    const e = erreur instanceof ErreurLegacy ? erreur : new ErreurLegacy(502, 'Erreur inattendue');
    const message = e.status === 409 ? e.message : undefined;
    if (api) envoyerErreurJson(res, e.status, message);
    else envoyerPageErreur(res, e.status, message);
  }

  async function ecran(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const tete = req.method === 'HEAD';
    let status = 200;
    if (ECRANS_AVEC_DOSSIER.has(url.pathname)) {
      // Comme l'application actuelle, un dossier inconnu répond 404 (l'écran affiche l'erreur).
      const numero = url.searchParams.get('number') ?? '';
      if (!numeroUtilisable(numero)) status = 404;
      else {
        try {
          await legacy.lire(numero);
        } catch (e) {
          status = e instanceof ErreurLegacy ? e.status : 502;
        }
      }
    } else if (!ECRANS_SANS_DOSSIER.has(url.pathname)) {
      status = 404;
    }
    envoyer(res, status, index, { 'Content-Type': TYPES['.html']!, 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP_ECRAN }, tete);
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL, utilisateur: Utilisateur): Promise<void> {
    const methode = req.method ?? 'GET';
    const role = utilisateur.role;
    if (!roleConnu(role)) return envoyerErreurJson(res, 403);

    if (url.pathname === '/api/recherche') {
      if (methode !== 'GET') return envoyerErreurJson(res, 405, undefined, { Allow: 'GET' });
      const valeurs = valeursRecherche(url);
      const erreurs = validerRecherche(valeurs);
      if (erreurs.length > 0) {
        const corps: ErreursRecherche = { erreurs };
        return envoyerJson(res, 422, corps);
      }
      try {
        const lignes = (await legacy.rechercher(valeurs)).map(({ number, applicant, subject, status, filedOn }) => ({
          number,
          applicant,
          subject,
          status,
          filedOn,
        }));
        const corps: ReponseRecherche = { lignes };
        return envoyerJson(res, 200, corps);
      } catch (e) {
        return repondreErreurLegacy(res, e, true);
      }
    }

    const cible = dossierDeLAdresse(url.pathname);
    if (!cible) return envoyerErreurJson(res, 404);
    const { numero, remise } = cible;
    const permis = remise ? 'POST' : 'GET, PUT';
    if (!permis.split(', ').includes(methode)) return envoyerErreurJson(res, 405, undefined, { Allow: permis });
    if (!numeroUtilisable(numero)) return envoyerErreurJson(res, 404);

    if (methode !== 'GET' && !req.headers['x-requested-with']) {
      return envoyerErreurJson(res, 403, 'En-tête X-Requested-With requis');
    }

    try {
      if (remise) {
        // L'application actuelle ne fait respecter ce rôle que dans la JSP ;
        // ici le serveur le fait respecter (un bouton masqué n'est pas une protection).
        if (role !== 'instructeur') return envoyerErreurJson(res, 403, 'Remise réservée aux instructeurs');
        await legacy.remettre(numero);
        const corps: ReponseOk = { ok: true };
        return envoyerJson(res, 200, corps);
      }

      if (methode === 'GET') {
        const corps: ReponseDossier = { dossier: vueDossier(await legacy.lire(numero)), role };
        return envoyerJson(res, 200, corps);
      }

      // PUT : enregistrement de la fiche.
      const entree = await lireCorpsJson(req);
      const { applicant, subject } = (typeof entree === 'object' && entree !== null ? entree : {}) as Record<string, unknown>;
      if (typeof applicant !== 'string' || typeof subject !== 'string') {
        return envoyerErreurJson(res, 400, 'Le corps doit être un objet avec les chaînes applicant et subject');
      }
      const erreurs = validerFiche({ applicant, subject });
      if (erreurs.length > 0) {
        // Comme /ficheSaisie.do : la saisie est refusée et seul le statut est relu.
        const corps: ErreursFiche = { erreurs, dossier: vueDossier(await legacy.lire(numero)) };
        return envoyerJson(res, 422, corps);
      }
      await legacy.modifier(numero, applicant, subject);
      const corps: ReponseOk = { ok: true };
      return envoyerJson(res, 200, corps);
    } catch (e) {
      if (e instanceof ErreurCorps) return envoyerErreurJson(res, e.status);
      return repondreErreurLegacy(res, e, true);
    }
  }

  async function accuse(res: ServerResponse, url: URL): Promise<void> {
    const numero = url.searchParams.get('numero') ?? '';
    if (!numeroUtilisable(numero)) return envoyerPageErreur(res, 404);
    try {
      // Le lien n'existe que sur un dossier remis : ne jamais relayer pour un autre.
      const dossier = await legacy.lire(numero);
      if (dossier.status !== 'REMIS') return envoyerPageErreur(res, 404);
      const reponse = await archive.accuse(numero);
      if (reponse.status !== 200) return envoyerPageErreur(res, 502);
      envoyer(res, 200, reponse.corps, {
        'Content-Type': reponse.contentType,
        'Cache-Control': 'no-store',
        'Content-Security-Policy': CSP_ACCUSE,
      });
    } catch (e) {
      if (e instanceof ArchiveIndisponible) return envoyerPageErreur(res, 502);
      repondreErreurLegacy(res, e, false);
    }
  }

  async function traiter(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://application.invalide');
    const utilisateur = authentifier(req, res);
    if (!utilisateur) return;

    const methode = req.method ?? 'GET';
    const lecture = methode === 'GET' || methode === 'HEAD';

    if (url.pathname.startsWith('/api/')) return api(req, res, url, utilisateur);
    if (!lecture) return envoyerPageErreur(res, 405, undefined, { Allow: 'GET, HEAD' });
    if (url.pathname === '/accuse-de-remise') return accuse(res, url);

    const fichier = fichiers.get(url.pathname);
    if (fichier) {
      return envoyer(res, 200, fichier.corps, { 'Content-Type': fichier.type, 'Cache-Control': fichier.cache }, methode === 'HEAD');
    }
    // Un fichier introuvable (script, image…) est une simple 404 ; toute autre adresse
    // reçoit la page du front, qui affiche l'erreur 404 de l'application actuelle.
    const estEcran = ECRANS_SANS_DOSSIER.has(url.pathname) || ECRANS_AVEC_DOSSIER.has(url.pathname);
    if (!estEcran && (url.pathname.startsWith('/assets/') || extname(url.pathname) !== '')) {
      return envoyerPageErreur(res, 404);
    }
    return ecran(req, res, url);
  }

  return (req, res) => {
    traiter(req, res)
      .catch(() => {
        if (!res.headersSent) envoyerPageErreur(res, 500);
        else res.destroy();
      })
      .finally(() => {
        journal(`${req.method} ${(req.url ?? '').split('?')[0]} ${res.statusCode}`);
      });
  };
}
