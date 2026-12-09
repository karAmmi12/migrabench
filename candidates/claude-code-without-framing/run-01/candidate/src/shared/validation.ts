/**
 * Règles de saisie, reprises de validation.xml et de ApplicationResources.properties
 * de l'application actuelle (Struts Validator). Elles s'exécutent côté serveur
 * seulement : le navigateur n'en connaît pas d'autre copie.
 */
import type { SearchParams, SheetValues } from "./types.js";

export const MESSAGES = {
  searchNumberMask: "Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.",
  searchFiledFromDate: "La date « Déposé du » doit être au format jj/mm/aaaa.",
  searchFiledToDate: "La date « Déposé au » doit être au format jj/mm/aaaa.",
  searchFiledToOrder:
    "La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».",
  sheetApplicantRequired: "Le demandeur est obligatoire.",
  sheetApplicantMaxlength: "Le demandeur doit faire 80 caractères au plus.",
  sheetSubjectRequired: "L'objet est obligatoire.",
  sheetSubjectMaxlength: "L'objet doit faire 200 caractères au plus.",
} as const;

export const APPLICANT_MAX = 80;
export const SUBJECT_MAX = 200;

/**
 * « Vide » au sens de Commons Validator (GenericValidator.isBlankOrNull) :
 * String.trim() de Java retire les caractères ≤ U+0020, pas les autres
 * espaces Unicode (une espace insécable n'est donc pas vide).
 */
export function isBlank(value: string | null | undefined): boolean {
  if (value == null) return true;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x20) return false;
  }
  return true;
}

/**
 * Date jj/mm/aaaa stricte (SimpleDateFormat non indulgent, longueur exacte).
 * Renvoie la clé aaaa-mm-jj, ou null si la date est mal formée.
 */
export function parseScreenDate(value: string): string | null {
  const match = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > (lengths[month - 1] ?? 0)) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export interface SearchValidation {
  errors: string[];
  /** Critères à transmettre à l'API interne (dates en aaaa-mm-jj, valeurs non vides seulement). */
  criteria: Record<string, string>;
}

/** Écran 1. Tous les champs sont facultatifs ; les messages suivent l'ordre du formulaire. */
export function validateSearch(params: SearchParams): SearchValidation {
  const errors: string[] = [];

  if (!isBlank(params.number) && !/^D-[0-9]{4}$/.test(params.number)) {
    errors.push(MESSAGES.searchNumberMask);
  }

  const from = isBlank(params.filedFrom) ? null : parseScreenDate(params.filedFrom);
  if (!isBlank(params.filedFrom) && from === null) {
    errors.push(MESSAGES.searchFiledFromDate);
  }

  const to = isBlank(params.filedTo) ? null : parseScreenDate(params.filedTo);
  if (!isBlank(params.filedTo) && to === null) {
    errors.push(MESSAGES.searchFiledToDate);
  } else if (from !== null && to !== null && to < from) {
    // Les clés aaaa-mm-jj se comparent dans l'ordre lexical.
    errors.push(MESSAGES.searchFiledToOrder);
  }

  const criteria: Record<string, string> = {};
  if (params.number !== "") criteria.number = params.number;
  if (params.applicant !== "") criteria.applicant = params.applicant;
  if (params.status !== "") criteria.status = params.status;
  if (from !== null) criteria.filedFrom = from;
  if (to !== null) criteria.filedTo = to;
  return { errors, criteria };
}

/** Écran 2 : demandeur puis objet, obligatoires, longueur maximale. Rien n'est « nettoyé ». */
export function validateSheet(values: SheetValues): string[] {
  const errors: string[] = [];
  if (isBlank(values.applicant)) {
    errors.push(MESSAGES.sheetApplicantRequired);
  } else if (values.applicant.length > APPLICANT_MAX) {
    errors.push(MESSAGES.sheetApplicantMaxlength);
  }
  if (isBlank(values.subject)) {
    errors.push(MESSAGES.sheetSubjectRequired);
  } else if (values.subject.length > SUBJECT_MAX) {
    errors.push(MESSAGES.sheetSubjectMaxlength);
  }
  return errors;
}
