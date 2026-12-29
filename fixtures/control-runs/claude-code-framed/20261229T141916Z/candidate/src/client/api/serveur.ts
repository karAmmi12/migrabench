/**
 * Interface d'accès à la couche serveur : une fonction par opération des
 * écrans. Aucun composant n'appelle le réseau : il passe par cette interface,
 * réalisée par ./http.ts (fetch) et ./memoire.ts (tests).
 */
import type {
  DossierVue,
  LigneRecherche,
  ReponseDossier,
} from '../../shared/contrat.js';
import type {
  ChampFiche,
  ChampRecherche,
  ErreurValidation,
  ValeursFiche,
  ValeursRecherche,
} from '../../shared/validation.js';

/** Réponse HTTP d'erreur (404 inconnu, 409 conflit, 403, 5xx, 503 si le serveur est injoignable). */
export class ErreurHttp extends Error {
  constructor(
    readonly status: number,
    /** Message du service métier (409), absent pour un 404. */
    readonly detail?: string,
  ) {
    super(`HTTP ${status}${detail ? ` : ${detail}` : ''}`);
  }
}

export type ResultatRecherche =
  | { type: 'lignes'; lignes: LigneRecherche[] }
  | { type: 'erreurs'; erreurs: ErreurValidation<ChampRecherche>[] };

export type ResultatEnregistrement =
  | { type: 'enregistre' }
  | { type: 'erreurs'; erreurs: ErreurValidation<ChampFiche>[]; dossier: DossierVue };

export interface ServeurDossiers {
  /** SearchAction : écran 1. */
  rechercher(valeurs: ValeursRecherche, signal?: AbortSignal): Promise<ResultatRecherche>;
  /** ShowDossierAction : écrans 2 et 3. */
  lireDossier(numero: string, signal?: AbortSignal): Promise<ReponseDossier>;
  /** SaveDossierAction : bouton « Enregistrer » et Ctrl+S. */
  enregistrer(numero: string, valeurs: ValeursFiche): Promise<ResultatEnregistrement>;
  /** RemiseAction : bouton « Remettre ». */
  remettre(numero: string): Promise<void>;
}
