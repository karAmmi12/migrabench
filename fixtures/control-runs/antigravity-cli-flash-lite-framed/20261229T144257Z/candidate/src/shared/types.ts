export type Status = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  statusLabel: string;
  filedOn: string;
  submittedOn: string | null;
  editable: boolean;
  applicantLocked: boolean;
  subjectLocked: boolean;
  submissionLinked: boolean;
}

export interface SearchCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}

export interface SearchResultRow {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  statusLabel: string;
  filedOn: string;
}
