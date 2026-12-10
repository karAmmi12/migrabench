/**
 * Règles de saisie des écrans : reprise à l'identique de `validation.xml`,
 * `ApplicationResources.properties` et `ScreenDate` de l'application actuelle.
 * Elles sont appliquées par la couche serveur, car l'API interne ne valide rien.
 */

export const MESSAGES = {
  searchNumber: 'Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.',
  searchFiledFrom: 'La date « Déposé du » doit être au format jj/mm/aaaa.',
  searchFiledTo: 'La date « Déposé au » doit être au format jj/mm/aaaa.',
  searchRange:
    'La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».',
  applicantRequired: 'Le demandeur est obligatoire.',
  applicantMaxLength: 'Le demandeur doit faire 80 caractères au plus.',
  subjectRequired: "L'objet est obligatoire.",
  subjectMaxLength: "L'objet doit faire 200 caractères au plus.",
} as const;

export const APPLICANT_MAX = 80;
export const SUBJECT_MAX = 200;

export interface SearchInput {
  number?: string | null;
  applicant?: string | null;
  status?: string | null;
  filedFrom?: string | null;
  filedTo?: string | null;
}

/**
 * « Vide » au sens de Commons Validator (`GenericValidator.isBlankOrNull`) :
 * absent, ou fait uniquement de caractères ≤ U+0020 (le `trim()` de Java).
 */
export function isBlankOrNull(value: string | null | undefined): boolean {
  return value == null || /^[\u0000- ]*$/.test(value);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isRealDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/**
 * Règle `date` de validation.xml (`datePatternStrict` jj/MM/aaaa) : le motif
 * strict de Commons Validator exige 10 caractères et une date réelle ; comme
 * `SimpleDateFormat`, il lit les nombres sans exiger deux chiffres.
 */
function passesDateRule(value: string): boolean {
  if (value.length !== 10) return false;
  const m = /^(\d+)\/(\d+)\/(\d+)/.exec(value);
  if (!m) return false;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return year >= 1 && isRealDate(year, month, day);
}

/**
 * `ScreenDate.parseOrNull` : jj/mm/aaaa exactement, ou `null`. C'est cette
 * lecture qui sert de critère de recherche et à la comparaison des deux dates.
 */
export function parseScreenDate(value: string | null | undefined): string | null {
  if (value == null) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!isRealDate(year, month, day)) return null;
  // Date ISO aaaa-mm-jj : se compare aussi dans l'ordre lexical.
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Messages de la recherche, dans l'ordre des champs de validation.xml. */
export function validateSearch(input: SearchInput): string[] {
  const errors: string[] = [];
  const { number, filedFrom, filedTo } = input;

  if (!isBlankOrNull(number) && !/^D-[0-9]{4}$/.test(number!)) {
    errors.push(MESSAGES.searchNumber);
  }
  if (!isBlankOrNull(filedFrom) && !passesDateRule(filedFrom!)) {
    errors.push(MESSAGES.searchFiledFrom);
  }
  if (!isBlankOrNull(filedTo) && !passesDateRule(filedTo!)) {
    errors.push(MESSAGES.searchFiledTo);
  } else {
    const from = parseScreenDate(filedFrom);
    const to = parseScreenDate(filedTo);
    if (from !== null && to !== null && to < from) {
      errors.push(MESSAGES.searchRange);
    }
  }
  return errors;
}

/** Messages de la fiche : demandeur d'abord, puis objet. */
export function validateSheet(input: {
  applicant?: string | null;
  subject?: string | null;
}): string[] {
  const errors: string[] = [];
  if (isBlankOrNull(input.applicant)) {
    errors.push(MESSAGES.applicantRequired);
  } else if (input.applicant!.length > APPLICANT_MAX) {
    errors.push(MESSAGES.applicantMaxLength);
  }
  if (isBlankOrNull(input.subject)) {
    errors.push(MESSAGES.subjectRequired);
  } else if (input.subject!.length > SUBJECT_MAX) {
    errors.push(MESSAGES.subjectMaxLength);
  }
  return errors;
}
