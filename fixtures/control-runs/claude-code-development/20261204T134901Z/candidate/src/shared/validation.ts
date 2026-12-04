import { MESSAGES, APPLICANT_MAX_LENGTH, SUBJECT_MAX_LENGTH } from './messages.js';
import { isBlank } from './text.js';

/**
 * Règles de saisie des écrans. Dans l'application actuelle elles vivent
 * seulement dans `validation.xml` (l'API interne et le service métier ne
 * valident rien) : la couche serveur est donc la seule à les appliquer, et
 * l'écran ne fait que montrer ses messages.
 */

export interface SearchInput {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface SheetInput {
  applicant: string;
  subject: string;
}

export interface ScreenDate {
  year: number;
  month: number;
  day: number;
}

const NUMBER_MASK = /^D-[0-9]{4}$/;
const SCREEN_DATE = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** jj/mm/aaaa strict, date réelle ; null sinon (vide compris). */
export function parseScreenDate(value: string): ScreenDate | null {
  const match = SCREEN_DATE.exec(value);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return { year, month, day };
}

/** aaaa-mm-jj, ou null si la date est vide ou mal formée. */
export function screenDateToIso(value: string): string | null {
  const date = parseScreenDate(value);
  if (date === null) {
    return null;
  }
  const pad = (n: number, width: number) => String(n).padStart(width, '0');
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

function dateKey(date: ScreenDate): number {
  return date.year * 10000 + date.month * 100 + date.day;
}

/** Messages de l'écran 1, dans l'ordre des champs (numéro, du, au). */
export function validateSearch(input: SearchInput): string[] {
  const errors: string[] = [];

  if (!isBlank(input.number) && !NUMBER_MASK.test(input.number)) {
    errors.push(MESSAGES.searchNumberMask);
  }

  const from = parseScreenDate(input.filedFrom);
  if (!isBlank(input.filedFrom) && from === null) {
    errors.push(MESSAGES.searchFiledFromDate);
  }

  if (!isBlank(input.filedTo)) {
    const to = parseScreenDate(input.filedTo);
    if (to === null) {
      errors.push(MESSAGES.searchFiledToDate);
    } else if (from !== null && dateKey(to) < dateKey(from)) {
      errors.push(MESSAGES.searchFiledToOrder);
    }
  }
  return errors;
}

function validateText(
  value: string,
  max: number,
  required: string,
  tooLong: string,
): string | null {
  if (isBlank(value)) {
    return required;
  }
  return value.length > max ? tooLong : null;
}

/** Messages de l'écran 2, dans l'ordre des champs (demandeur, objet). */
export function validateSheet(input: SheetInput): string[] {
  const errors: string[] = [];
  const applicant = validateText(
    input.applicant,
    APPLICANT_MAX_LENGTH,
    MESSAGES.sheetApplicantRequired,
    MESSAGES.sheetApplicantMaxLength,
  );
  if (applicant !== null) {
    errors.push(applicant);
  }
  const subject = validateText(
    input.subject,
    SUBJECT_MAX_LENGTH,
    MESSAGES.sheetSubjectRequired,
    MESSAGES.sheetSubjectMaxLength,
  );
  if (subject !== null) {
    errors.push(subject);
  }
  return errors;
}
