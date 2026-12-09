/** Contrat JSON entre le front et la couche serveur. */

export type StatusName = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

/** Critères saisis sur l'écran de recherche, tels que saisis (jamais normalisés). */
export interface SearchQuery {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

/** Ligne du tableau de résultats. Les dates sont en jj/mm/aaaa. */
export interface SearchRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  filedOn: string;
}

export interface SearchResponse {
  results: SearchRow[];
}

/** Dossier prêt à afficher par la fiche et la remise. Les dates sont en jj/mm/aaaa. */
export interface DossierView {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  statusLabel: string;
  filedOn: string;
  submittedOn: string | null;
  applicantLocked: boolean;
  subjectLocked: boolean;
  /** Bouton « Enregistrer » et Ctrl+S présents. */
  editable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  submissionLinked: boolean;
  /** L'utilisateur peut remettre le dossier (rôle instructeur). */
  canSubmit: boolean;
}

export interface SheetInput {
  applicant: string;
  subject: string;
}

/** Saisie refusée : messages à afficher dans l'ordre, et dossier relu (statut à jour). */
export interface ValidationFailure {
  errors: string[];
  dossier?: DossierView;
}

export interface ErrorBody {
  error: string;
}
