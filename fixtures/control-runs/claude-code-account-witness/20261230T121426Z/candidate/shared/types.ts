/** Types échangés entre le navigateur et la couche serveur. */

export type Status = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
export type Role = 'agent' | 'instructeur';

export const STATUS_LABELS: Record<Status, string> = {
  BROUILLON: 'Brouillon',
  EN_INSTRUCTION: 'En instruction',
  REMIS: 'Remis',
};

/** Dossier tel que l'API interne le renvoie (dates au format aaaa-mm-jj). */
export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
  submittedOn: string | null;
}

/** Critères saisis sur l'écran de recherche, tels que tapés. */
export interface SearchInput {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface Session {
  username: string;
  role: Role;
}

export interface SearchResponse {
  dossiers: Dossier[];
}

/** Réponse 422 : saisie refusée, messages dans l'ordre d'affichage. */
export interface ValidationFailure {
  errors: string[];
  /** Fiche : dossier relu, car seul le statut est rafraîchi, pas la saisie. */
  dossier?: Dossier;
}

export interface ApiError {
  error: string;
}
