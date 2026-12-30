/**
 * Règles de saisie de validation.xml (Struts Validator), reprises à
 * l'identique. Elles sont appliquées par la couche serveur : l'API interne,
 * elle, ne valide rien.
 */
import {
  APPLICANT_MAX_LENGTH,
  MESSAGES,
  SUBJECT_MAX_LENGTH,
} from './messages.ts';
import type { SearchInput } from './types.ts';

/** Vide ou espaces seuls, comme GenericValidator.isBlankOrNull (String.trim de Java). */
export function isBlank(value: string | null | undefined): boolean {
  return value === null || value === undefined || /^[\u0000- ]*$/.test(value);
}

export interface ScreenDate {
  year: number;
  month: number;
  day: number;
}

/**
 * Date jj/mm/aaaa stricte : exactement dix caractères, jour et mois sur deux
 * chiffres, date existante. `null` sinon.
 */
export function parseScreenDate(value: string): ScreenDate | null {
  const match = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(2000, month, 0)).getUTCDate(); // année bissextile 2000
  const max = month === 2 && !isLeapYear(year) ? 28 : daysInMonth;
  if (day > max) return null;
  return { year, month, day };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Clé aaaammjj, comparable comme un entier. */
function sortableKey(date: ScreenDate): number {
  return date.year * 10000 + date.month * 100 + date.day;
}

/** aaaa-mm-jj, le format que l'API interne attend. */
export function toIsoDate(date: ScreenDate): string {
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

export interface SearchCriteria {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}

export interface SearchValidation {
  errors: string[];
  /** Critères à transmettre à l'API interne : vide ou absent = pas de critère. */
  criteria: SearchCriteria;
}

/** Écran 1. Tous les champs sont facultatifs. */
export function validateSearch(input: Partial<SearchInput>): SearchValidation {
  const number = input.number ?? '';
  const applicant = input.applicant ?? '';
  const status = input.status ?? '';
  const filedFrom = input.filedFrom ?? '';
  const filedTo = input.filedTo ?? '';

  const errors: string[] = [];
  if (!isBlank(number) && !/^D-[0-9]{4}$/.test(number)) {
    errors.push(MESSAGES.searchNumberMask);
  }
  if (!isBlank(filedFrom) && parseScreenDate(filedFrom) === null) {
    errors.push(MESSAGES.searchFiledFromDate);
  }
  const from = parseScreenDate(filedFrom);
  const to = parseScreenDate(filedTo);
  if (!isBlank(filedTo) && to === null) {
    errors.push(MESSAGES.searchFiledToDate);
  } else if (from && to && sortableKey(to) < sortableKey(from)) {
    errors.push(MESSAGES.searchFiledToOrder);
  }

  const criteria: SearchCriteria = {};
  if (number !== '') criteria.number = number;
  if (applicant !== '') criteria.applicant = applicant;
  if (status !== '') criteria.status = status;
  if (from) criteria.filedFrom = toIsoDate(from);
  if (to) criteria.filedTo = toIsoDate(to);
  return { errors, criteria };
}

/** Écran 2 : demandeur et objet obligatoires, 80 et 200 caractères au plus. */
export function validateSheet(applicant: string, subject: string): string[] {
  const errors: string[] = [];
  if (isBlank(applicant)) errors.push(MESSAGES.sheetApplicantRequired);
  else if (applicant.length > APPLICANT_MAX_LENGTH) errors.push(MESSAGES.sheetApplicantMaxLength);
  if (isBlank(subject)) errors.push(MESSAGES.sheetSubjectRequired);
  else if (subject.length > SUBJECT_MAX_LENGTH) errors.push(MESSAGES.sheetSubjectMaxLength);
  return errors;
}
