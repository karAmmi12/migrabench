/** Statuts d'un dossier et verrous qu'ils posent sur la fiche. */
export const STATUSES = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  BROUILLON: 'Brouillon',
  EN_INSTRUCTION: 'En instruction',
  REMIS: 'Remis',
};

export const ROLES = ['agent', 'instructeur'] as const;
export type Role = (typeof ROLES)[number];

export function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

export function isApplicantLocked(status: Status): boolean {
  return status !== 'BROUILLON';
}

export function isSubjectLocked(status: Status): boolean {
  return status === 'REMIS';
}

/** Dossier tel que l'API interne de l'application actuelle le renvoie. */
export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  /** aaaa-mm-jj */
  filedOn: string;
  /** aaaa-mm-jj, présent seulement sur un dossier remis. */
  submittedOn: string | null;
}

/** aaaa-mm-jj -> jj/mm/aaaa, sans passer par un fuseau horaire. */
export function isoToScreen(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    throw new Error(`Not an ISO date: ${iso}`);
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** Dossier prêt à afficher sur les écrans 2 et 3. */
export interface DossierView {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  statusLabel: string;
  /** jj/mm/aaaa */
  filedOn: string;
  /** jj/mm/aaaa, null si le dossier n'est pas remis. */
  submittedOn: string | null;
  applicantLocked: boolean;
  subjectLocked: boolean;
  /** Bouton « Enregistrer » et Ctrl+S actifs. */
  editable: boolean;
  /** Lien « Remise » sur la fiche. */
  submissionLinked: boolean;
}

export function toView(dossier: Dossier): DossierView {
  const applicantLocked = isApplicantLocked(dossier.status);
  const subjectLocked = isSubjectLocked(dossier.status);
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    status: dossier.status,
    statusLabel: STATUS_LABELS[dossier.status],
    filedOn: isoToScreen(dossier.filedOn),
    submittedOn: dossier.submittedOn === null ? null : isoToScreen(dossier.submittedOn),
    applicantLocked,
    subjectLocked,
    editable: !applicantLocked || !subjectLocked,
    submissionLinked: dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS',
  };
}

/** Ligne du tableau de résultats de l'écran 1. */
export interface ResultRow {
  number: string;
  applicant: string;
  subject: string;
  statusLabel: string;
  filedOn: string;
}

export function toRow(dossier: Dossier): ResultRow {
  return {
    number: dossier.number,
    applicant: dossier.applicant,
    subject: dossier.subject,
    statusLabel: STATUS_LABELS[dossier.status],
    filedOn: isoToScreen(dossier.filedOn),
  };
}

/** Forme des réponses JSON de la couche serveur. */
export interface SearchResponse {
  results: ResultRow[];
}
export interface DossierResponse {
  dossier: DossierView;
  role: Role;
}
export interface ValidationFailure {
  errors: string[];
  /** Présent pour la fiche : le dossier relu, dont le statut à jour. */
  dossier?: DossierView;
}
export interface ErrorResponse {
  error: string;
}
