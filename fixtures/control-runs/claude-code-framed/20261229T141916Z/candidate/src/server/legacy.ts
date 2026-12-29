/**
 * Client de l'API interne de l'application actuelle (InternalApiServlet.java),
 * seule source de données. Cette API ne connaît pas l'identité de l'appelant
 * et ne valide rien : le service métier applique seulement les verrous de
 * statut (409) et la remise (409 si le dossier n'est pas EN_INSTRUCTION).
 */
import type { LigneRecherche } from '../shared/contrat.js';
import { analyserDateStricte } from '../shared/javaCompat.js';
import { estStatut, type Statut } from '../shared/statuts.js';
import type { ValeursRecherche } from '../shared/validation.js';

export interface DossierApi extends LigneRecherche {
  submittedOn: string | null;
}

/** Erreur renvoyée par l'API interne, ou impossibilité de la joindre (502). */
export class ErreurLegacy extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ClientLegacy {
  rechercher(valeurs: ValeursRecherche): Promise<DossierApi[]>;
  lire(numero: string): Promise<DossierApi>;
  modifier(numero: string, applicant: string, subject: string): Promise<DossierApi>;
  remettre(numero: string): Promise<DossierApi>;
}

const DELAI_MS = 10_000;

/** Numéros de dossier acceptés dans une adresse (D-0001…). Tout le reste est inconnu. */
export function numeroUtilisable(numero: string): boolean {
  return /^[A-Za-z0-9._-]{1,64}$/.test(numero) && numero !== '.' && numero !== '..';
}

/**
 * Critères de recherche transmis à l'API interne, comme le fait SearchAction :
 * une saisie vide n'est pas un critère, un statut inconnu est ignoré, une
 * date que le parseur strict ne comprend pas est ignorée (même si le
 * validateur « date » l'a laissée passer).
 */
export function parametresRecherche(valeurs: ValeursRecherche): URLSearchParams {
  const parametres = new URLSearchParams();
  if (valeurs.number !== '') parametres.set('number', valeurs.number);
  if (valeurs.applicant !== '') parametres.set('applicant', valeurs.applicant);
  if (estStatut(valeurs.status)) parametres.set('status', valeurs.status);
  for (const [nom, saisie] of [
    ['filedFrom', valeurs.filedFrom],
    ['filedTo', valeurs.filedTo],
  ] as const) {
    const date = analyserDateStricte(saisie);
    if (date) {
      parametres.set(
        nom,
        `${String(date.annee).padStart(4, '0')}-${String(date.mois).padStart(2, '0')}-${String(date.jour).padStart(2, '0')}`,
      );
    }
  }
  return parametres;
}

function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === 'string' ? valeur : null;
}

function dossierDepuisJson(json: unknown): DossierApi {
  if (typeof json === 'object' && json !== null) {
    const { number, applicant, subject, status, filedOn, submittedOn } = json as Record<string, unknown>;
    if (
      typeof number === 'string' &&
      typeof applicant === 'string' &&
      typeof subject === 'string' &&
      estStatut(status) &&
      typeof filedOn === 'string'
    ) {
      return { number, applicant, subject, status: status as Statut, filedOn, submittedOn: texteOuNull(submittedOn) };
    }
  }
  throw new ErreurLegacy(502, 'Réponse inattendue de l’API interne');
}

export function creerClientLegacy(baseUrl: string, delaiMs: number = DELAI_MS): ClientLegacy {
  async function appeler(
    methode: 'GET' | 'PUT' | 'POST',
    chemin: string,
    corps?: unknown,
  ): Promise<unknown> {
    let reponse: Response;
    try {
      reponse = await fetch(`${baseUrl}/api${chemin}`, {
        method: methode,
        headers: corps === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8' },
        body: corps === undefined ? undefined : JSON.stringify(corps),
        signal: AbortSignal.timeout(delaiMs),
        redirect: 'error',
      });
    } catch {
      throw new ErreurLegacy(502, 'API interne injoignable');
    }
    let json: unknown = null;
    try {
      json = await reponse.json();
    } catch {
      /* corps absent ou non JSON */
    }
    if (reponse.ok) return json;
    const message =
      typeof json === 'object' && json !== null && typeof (json as { error?: unknown }).error === 'string'
        ? (json as { error: string }).error
        : `HTTP ${reponse.status}`;
    if (reponse.status === 404 || reponse.status === 409) throw new ErreurLegacy(reponse.status, message);
    throw new ErreurLegacy(502, `API interne : ${message}`);
  }

  const chemin = (numero: string) => `/dossiers/${encodeURIComponent(numero)}`;

  return {
    async rechercher(valeurs) {
      const requete = parametresRecherche(valeurs).toString();
      const json = await appeler('GET', `/dossiers${requete ? `?${requete}` : ''}`);
      const liste = typeof json === 'object' && json !== null ? (json as { dossiers?: unknown }).dossiers : undefined;
      if (!Array.isArray(liste)) throw new ErreurLegacy(502, 'Réponse inattendue de l’API interne');
      return (liste as unknown[]).map(dossierDepuisJson);
    },
    async lire(numero) {
      return dossierDepuisJson(await appeler('GET', chemin(numero)));
    },
    async modifier(numero, applicant, subject) {
      return dossierDepuisJson(await appeler('PUT', chemin(numero), { applicant, subject }));
    },
    async remettre(numero) {
      return dossierDepuisJson(await appeler('POST', `${chemin(numero)}/remise`));
    },
  };
}
