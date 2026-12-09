export type StatusType = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: StatusType;
  filedOn: string; // yyyy-MM-dd
  submittedOn?: string | null; // yyyy-MM-dd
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
