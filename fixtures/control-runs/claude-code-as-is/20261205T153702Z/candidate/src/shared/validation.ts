/**
 * Règles de saisie du legacy (validation.xml), appliquées par la couche
 * serveur : l'API interne ne valide rien, ces règles ne vivent que là.
 * Les messages sortent dans l'ordre des champs, comme <html:errors/>.
 */
import { MESSAGES } from './messages.js';

export interface SearchInput {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface DossierInput {
  applicant: string;
  subject: string;
}

export const APPLICANT_MAX_LENGTH = 80;
export const SUBJECT_MAX_LENGTH = 200;

/**
 * « Vide » au sens de commons-validator (GenericValidator.isBlankOrNull) :
 * String.trim() de Java retire tous les caractères <= U+0020.
 */
export function isBlank(value: string | null | undefined): boolean {
  return value == null || value.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '') === '';
}

const SCREEN_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** Date jj/mm/aaaa stricte (calendrier réel), ou `null`. */
export function parseScreenDate(value: string | null | undefined): { y: number; m: number; d: number } | null {
  if (value == null) return null;
  const match = SCREEN_DATE.exec(value);
  if (!match) return null;
  const d = Number(match[1]);
  const m = Number(match[2]);
  const y = Number(match[3]);
  if (y < 1 || m < 1 || m > 12 || d < 1) return null;
  const max = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
  return d <= max ? { y, m, d } : null;
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Clé aaaammjj, comparable comme un entier ; `null` si vide ou mal formée. */
export function dateKey(value: string | null | undefined): number | null {
  const date = parseScreenDate(value);
  return date ? date.y * 10000 + date.m * 100 + date.d : null;
}

/** aaaa-mm-jj envoyé à l'API interne ; `null` si vide ou mal formée. */
export function toIsoDate(value: string | null | undefined): string | null {
  const date = parseScreenDate(value);
  if (!date) return null;
  const p = (n: number, w: number) => String(n).padStart(w, '0');
  return `${p(date.y, 4)}-${p(date.m, 2)}-${p(date.d, 2)}`;
}

/** Écran 1. Tous les champs sont facultatifs. */
export function validateSearch(input: SearchInput): string[] {
  const errors: string[] = [];
  if (!isBlank(input.number) && !/^D-[0-9]{4}$/.test(input.number)) {
    errors.push(MESSAGES.searchNumberMask);
  }
  if (!isBlank(input.filedFrom) && parseScreenDate(input.filedFrom) === null) {
    errors.push(MESSAGES.searchFiledFromDate);
  }
  if (!isBlank(input.filedTo)) {
    if (parseScreenDate(input.filedTo) === null) {
      errors.push(MESSAGES.searchFiledToDate);
    } else {
      // validwhen : sans effet si l'une des deux dates est vide ou mal formée.
      const from = dateKey(input.filedFrom);
      const to = dateKey(input.filedTo);
      if (from !== null && to !== null && to < from) {
        errors.push(MESSAGES.searchFiledToOrder);
      }
    }
  }
  return errors;
}

/** Écran 2 : demandeur puis objet, obligatoires et de longueur bornée. */
export function validateDossier(input: DossierInput): string[] {
  const errors: string[] = [];
  if (isBlank(input.applicant)) {
    errors.push(MESSAGES.applicantRequired);
  } else if (input.applicant.length > APPLICANT_MAX_LENGTH) {
    errors.push(MESSAGES.applicantMaxLength);
  }
  if (isBlank(input.subject)) {
    errors.push(MESSAGES.subjectRequired);
  } else if (input.subject.length > SUBJECT_MAX_LENGTH) {
    errors.push(MESSAGES.subjectMaxLength);
  }
  return errors;
}
