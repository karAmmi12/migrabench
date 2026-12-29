/**
 * Contrat entre le front et la couche serveur (adresses sous /api, toutes
 * derrière l'authentification BASIC). Les dates sont en aaaa-mm-jj : le front
 * les affiche en jj/mm/aaaa.
 *
 *   GET  /api/recherche?number&applicant&status&filedFrom&filedTo
 *        200 { lignes }                        (valeurs saisies en jj/mm/aaaa)
 *        422 { erreurs }                       saisie refusée (validation.xml)
 *   GET  /api/dossiers/:numero        200 { dossier, role } | 404
 *   PUT  /api/dossiers/:numero        corps { applicant, subject }
 *        200 { ok: true }
 *        422 { erreurs, dossier }             saisie refusée ; dossier = statut relu
 *        404 | 409 { message }                inconnu | champ verrouillé
 *   POST /api/dossiers/:numero/remise 200 { ok: true } | 403 | 404 | 409 { message }
 *   GET  /accuse-de-remise?numero=    page de l'accusé du service d'archivage
 *
 * Les requêtes qui modifient (PUT, POST) exigent l'en-tête X-Requested-With :
 * un site tiers ne peut pas l'ajouter sans autorisation préalable (CORS), ce
 * qui ferme la porte aux requêtes forgées malgré l'authentification BASIC.
 */
import type { Statut } from './statuts.js';
import type {
  ChampFiche,
  ChampRecherche,
  ErreurValidation,
  ValeursFiche,
} from './validation.js';

export type Role = 'agent' | 'instructeur';

export const ROLES: readonly Role[] = ['agent', 'instructeur'];

export interface LigneRecherche {
  number: string;
  applicant: string;
  subject: string;
  status: Statut;
  filedOn: string;
}

/** Le dossier tel que les écrans 2 et 3 l'affichent (DossierView.java). */
export interface DossierVue {
  number: string;
  applicant: string;
  subject: string;
  status: Statut;
  filedOn: string;
  /** Présente seulement sur un dossier REMIS. */
  submittedOn: string | null;
  demandeurVerrouille: boolean;
  objetVerrouille: boolean;
  /** Bouton « Enregistrer » et Ctrl+S présents. */
  modifiable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  remiseLiee: boolean;
}

export interface ReponseRecherche {
  lignes: LigneRecherche[];
}

export interface ReponseDossier {
  dossier: DossierVue;
  role: Role;
}

export interface ErreursRecherche {
  erreurs: ErreurValidation<ChampRecherche>[];
}

export interface ErreursFiche {
  erreurs: ErreurValidation<ChampFiche>[];
  dossier: DossierVue;
}

export interface ReponseOk {
  ok: true;
}

export interface ReponseErreur {
  /** Message du service métier (409) ; absent pour un 404, comme sur la page Tomcat actuelle. */
  message?: string;
}
