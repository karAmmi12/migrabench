export type StatusType = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusType;
  filedOn: string; // YYYY-MM-DD
  submittedOn?: string | null; // YYYY-MM-DD
}

export interface UserSession {
  username: string;
  role: 'agent' | 'instructeur';
}

export interface ArchiveConfig {
  archiveUrl: string;
  archiveToken: string;
}
