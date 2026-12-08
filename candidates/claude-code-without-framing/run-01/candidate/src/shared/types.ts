/** Types échangés entre la couche serveur et le front. */

export type StatusCode = "BROUILLON" | "EN_INSTRUCTION" | "REMIS";
export type Role = "agent" | "instructeur";

/** Ligne du tableau de résultats de l'écran « Recherche de dossiers ». */
export interface SearchRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
}

/** Dossier prêt à afficher (équivalent du DossierView de l'application actuelle). */
export interface DossierView {
  number: string;
  applicant: string;
  subject: string;
  status: StatusCode;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
  /** jj/mm/aaaa, null tant que le dossier n'est pas remis. */
  submittedOn: string | null;
  applicantLocked: boolean;
  subjectLocked: boolean;
  /** Bouton « Enregistrer » et Ctrl+S actifs. */
  editable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  submissionLinked: boolean;
}

export interface SearchResponse {
  dossiers: SearchRow[];
}

export interface DossierResponse {
  dossier: DossierView;
  role: Role;
}

/** Saisie refusée : messages à afficher, dans l'ordre, au-dessus du formulaire. */
export interface ValidationErrorResponse {
  errors: string[];
  /** Présent pour la fiche : le dossier relu (le statut peut avoir changé). */
  dossier?: DossierView;
  role?: Role;
}

export interface SearchParams {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface SheetValues {
  applicant: string;
  subject: string;
}
