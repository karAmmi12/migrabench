/** Types et règles d'affichage partagés entre le front et la couche serveur. */

export type Status = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';

export const STATUSES: readonly Status[] = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'];

export const STATUS_LABELS: Record<Status, string> = {
  BROUILLON: 'Brouillon',
  EN_INSTRUCTION: 'En instruction',
  REMIS: 'Remis',
};

/** Verrou posé par le statut sur les champs modifiables de la fiche. */
export const STATUS_LOCKS: Record<Status, { applicant: boolean; subject: boolean }> = {
  BROUILLON: { applicant: false, subject: false },
  EN_INSTRUCTION: { applicant: true, subject: false },
  REMIS: { applicant: true, subject: true },
};

export function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

/** Bouton « Enregistrer » et Ctrl+S actifs : au moins un champ reste modifiable. */
export function isEditable(status: Status): boolean {
  const lock = STATUS_LOCKS[status];
  return !lock.applicant || !lock.subject;
}

/** Lien « Remise » de la fiche. */
export function isSubmissionLinked(status: Status): boolean {
  return status === 'EN_INSTRUCTION' || status === 'REMIS';
}

/** Dossier tel que l'API interne le renvoie (dates aaaa-mm-jj). */
export interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
  submittedOn: string | null;
}

export interface SearchRow {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
}

export const SEARCH_FIELDS = ['number', 'applicant', 'status', 'filedFrom', 'filedTo'] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];
export type SearchValues = Record<SearchField, string>;

/** Données d'un écran, calculées par la couche serveur. */
export type ScreenData =
  | { kind: 'search'; errors: string[]; results: SearchRow[] | null }
  | { kind: 'fiche'; dossier: Dossier }
  | { kind: 'remise'; dossier: Dossier; canSubmit: boolean };

/** Date aaaa-mm-jj de l'API interne, affichée jj/mm/aaaa comme sur les écrans actuels. */
export function toScreenDate(iso: string): string {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}
