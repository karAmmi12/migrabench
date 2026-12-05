/** Contrat JSON entre le navigateur et la couche serveur (préfixe /bff). */

export type StatusName = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

/** Ligne du tableau de résultats de la recherche, prête à afficher. */
export interface ResultRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
}

/** Réponse de la recherche : soit des erreurs de saisie, soit des résultats. */
export interface SearchResponse {
  errors: string[];
  /** `null` quand la saisie est refusée : pas de résultats affichés. */
  results: ResultRow[] | null;
}

/** Dossier prêt à afficher (équivalent de DossierView du legacy). */
export interface DossierView {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
  /** jj/mm/aaaa, `null` si le dossier n'est pas remis. */
  submittedOn: string | null;
  applicantLocked: boolean;
  subjectLocked: boolean;
  /** Bouton « Enregistrer » et Ctrl+S présents. */
  editable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  submissionLinked: boolean;
}

export interface DossierResponse {
  dossier: DossierView;
  /** Vrai si l'utilisateur identifié a le rôle `instructeur`. */
  viewerIsInstructeur: boolean;
}

/** Réponse à l'enregistrement d'une fiche. */
export interface SaveResponse {
  errors: string[];
  /** Dossier relu (le statut peut avoir changé). */
  dossier: DossierView;
}

export interface ErrorResponse {
  error: string;
}
