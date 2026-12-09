export type Status = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string; // ISO yyyy-MM-dd
  submittedOn?: string | null; // ISO yyyy-MM-dd
}

export interface SessionInfo {
  username: string;
  role: 'agent' | 'instructeur';
  archiveUrl: string;
  archiveToken: string;
}
