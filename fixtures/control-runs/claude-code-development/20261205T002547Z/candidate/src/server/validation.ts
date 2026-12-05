import { APPLICANT_MAX, MESSAGES, SUBJECT_MAX } from '../shared/messages.js';
import { SEARCH_FIELDS, type SearchField, type SearchValues } from '../shared/dossier.js';

/**
 * « Vide » au sens de Struts (GenericValidator.isBlankOrNull) : String.trim() de Java
 * retire les caractères jusqu'à U+0020, pas les autres espaces Unicode.
 */
export function isBlank(value: string): boolean {
  return value.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '') === '';
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Date jj/mm/aaaa stricte (2+2+4 chiffres) → clé aaaammjj, ou `null`. */
export function dateKey(value: string): string | null {
  const match = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(value);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return `${match[3]}${match[2]}${match[1]}`;
}

/** Clé aaaammjj → aaaa-mm-jj, format de l'API interne. */
export function keyToIso(key: string): string {
  return `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
}

/** Valeurs de la recherche : un champ absent vaut la chaîne vide. */
export function searchValuesOf(query: Record<string, unknown>): SearchValues {
  const values = {} as SearchValues;
  for (const field of SEARCH_FIELDS) {
    const raw = query[field];
    const first = Array.isArray(raw) ? raw[0] : raw;
    values[field] = typeof first === 'string' ? first : '';
  }
  return values;
}

/** Règles de validation.xml pour l'écran de recherche, dans l'ordre des champs. */
export function validateSearch(values: SearchValues): string[] {
  const errors: string[] = [];
  if (!isBlank(values.number) && !/^D-[0-9]{4}$/.test(values.number)) {
    errors.push(MESSAGES.searchNumber);
  }
  const fromKey = isBlank(values.filedFrom) ? null : dateKey(values.filedFrom);
  if (!isBlank(values.filedFrom) && fromKey === null) {
    errors.push(MESSAGES.searchFiledFrom);
  }
  const toKey = isBlank(values.filedTo) ? null : dateKey(values.filedTo);
  if (!isBlank(values.filedTo) && toKey === null) {
    errors.push(MESSAGES.searchFiledTo);
  } else if (fromKey !== null && toKey !== null && toKey < fromKey) {
    errors.push(MESSAGES.searchRange);
  }
  return errors;
}

/** Règles de validation.xml pour la fiche : demandeur puis objet. */
export function validateSheet(applicant: string, subject: string): string[] {
  const errors: string[] = [];
  if (isBlank(applicant)) {
    errors.push(MESSAGES.applicantRequired);
  } else if (applicant.length > APPLICANT_MAX) {
    errors.push(MESSAGES.applicantMaxlength);
  }
  if (isBlank(subject)) {
    errors.push(MESSAGES.subjectRequired);
  } else if (subject.length > SUBJECT_MAX) {
    errors.push(MESSAGES.subjectMaxlength);
  }
  return errors;
}

export type { SearchField };
