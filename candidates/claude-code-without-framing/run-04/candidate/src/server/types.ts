/**
 * Contrat entre la couche serveur et le front. Ce fichier ne contient que des
 * types : le front l'importe avec `import type`.
 */

export type StatusName = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

/** Ligne du tableau de résultats (écran « Recherche de dossiers »). */
export interface SearchRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
}

export interface SearchResponse {
  dossiers: SearchRow[];
}

/** Dossier prêt à afficher (équivalent du `DossierView` du legacy). */
export interface DossierView {
  number: string;
  applicant: string;
  subject: string;
  status: StatusName;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
  /** jj/mm/aaaa, `null` tant que le dossier n'est pas remis. */
  submittedOn: string | null;
  applicantLocked: boolean;
  subjectLocked: boolean;
  /** Bouton « Enregistrer » et Ctrl+S actifs. */
  editable: boolean;
  /** Lien « Remise » présent sur la fiche. */
  submissionLinked: boolean;
  /** Le bouton « Remettre » est proposé à l'utilisateur connecté. */
  canSubmit: boolean;
}

/** Saisie refusée : les messages, dans l'ordre d'affichage. */
export interface ValidationFailure {
  errors: string[];
  /** Fiche : dossier relu (le statut peut avoir changé), la saisie reste côté front. */
  dossier?: DossierView;
}

export interface ErrorBody {
  error: string;
}

export interface SaveRequest {
  applicant: string;
  subject: string;
}
