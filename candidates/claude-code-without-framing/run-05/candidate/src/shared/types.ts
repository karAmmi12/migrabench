/** Types échangés entre la couche serveur et le front. */

export type StatusName = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
export type Role = 'agent' | 'instructeur';

/** Ligne du tableau de résultats (dates en jj/mm/aaaa). */
export interface SearchRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  filedOn: string;
}

export interface SearchResponse {
  rows: SearchRow[];
}

/** Dossier prêt à afficher : dates en jj/mm/aaaa, verrous déjà calculés. */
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
  /** Bouton « Enregistrer » et Ctrl+S actifs. */
  editable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  submissionLinked: boolean;
}

export interface DossierResponse {
  dossier: DossierView;
  /** Rôle de l'utilisateur connecté. */
  role: Role;
}

export interface SheetInput {
  applicant: string;
  subject: string;
}

/** Saisie refusée : messages à afficher, dans l'ordre. */
export interface ValidationFailure {
  errors: string[];
  /** Fiche : dossier relu (le statut peut avoir changé), saisie non touchée. */
  dossier?: DossierView;
}

export interface ApiError {
  error: string;
}
