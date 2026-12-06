export type DossierStatus = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: DossierStatus;
  filedOn: string; // YYYY-MM-DD
  submittedOn?: string | null; // YYYY-MM-DD
  archiveUrl?: string;
}

export interface UserInfo {
  username: string;
  role: 'agent' | 'instructeur';
}

export interface SearchCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}
