export type DossierStatus = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: DossierStatus;
  filedOn: string; // YYYY-MM-DD
  submittedOn?: string | null; // YYYY-MM-DD
}

export interface UserInfo {
  username: string;
  role: 'agent' | 'instructeur';
  archiveUrl: string;
  archiveToken: string;
}
