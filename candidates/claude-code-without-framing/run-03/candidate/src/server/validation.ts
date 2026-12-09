/**
 * Règles de saisie des écrans, portées de `validation.xml` et de
 * `ApplicationResources.properties` de l'application actuelle. Elles ne
 * vivent que dans l'écran : l'API interne ne les applique pas, c'est donc
 * cette couche qui les applique, côté serveur, avant d'appeler l'API.
 */

export const MESSAGES = {
  searchNumber: "Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.",
  searchFiledFrom: "La date « Déposé du » doit être au format jj/mm/aaaa.",
  searchFiledTo: "La date « Déposé au » doit être au format jj/mm/aaaa.",
  searchRange:
    "La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».",
  applicantRequired: "Le demandeur est obligatoire.",
  applicantMaxLength: "Le demandeur doit faire 80 caractères au plus.",
  subjectRequired: "L'objet est obligatoire.",
  subjectMaxLength: "L'objet doit faire 200 caractères au plus.",
} as const;

export const APPLICANT_MAX = 80;
export const SUBJECT_MAX = 200;

/** `GenericValidator.isBlankOrNull` : `trim()` de Java retire tout caractère <= U+0020. */
function isBlank(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x20) return false;
  }
  return true;
}

function isJulianLeap(year: number): boolean {
  return year % 4 === 0;
}

function isGregorianLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysIn(month: number, leap: boolean): number {
  if (month === 2) return leap ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Règle `date` de Struts (`datePatternStrict` = dd/MM/yyyy) : un
 * `SimpleDateFormat` non indulgent lit un préfixe `n/n/n`, puis la longueur
 * totale doit être celle du motif (10). Le calendrier de `SimpleDateFormat`
 * est julien avant le 15/10/1582, grégorien ensuite ; l'année 0 n'existe pas.
 */
export function strutsAcceptsDate(value: string): boolean {
  if (isBlank(value)) return true;
  const match = /^([0-9]+)\/([0-9]+)\/([0-9]+)/.exec(value);
  if (!match || value.length !== 10) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const julian = year < 1582 || (year === 1582 && (month < 10 || (month === 10 && day < 15)));
  if (year === 1582 && month === 10 && day > 4 && day < 15) return false;
  return day <= daysIn(month, julian ? isJulianLeap(year) : isGregorianLeap(year));
}

/**
 * `ScreenDate.parseOrNull` : `dd/MM/uuuu` strict de `java.time` (calendrier
 * grégorien proleptique). Renvoie la date au format aaaa-mm-jj attendu par
 * l'API interne, ou `null` si la saisie est vide ou mal formée. Une saisie que
 * Struts accepte sans que `java.time` la lise (rare) n'est pas un critère.
 */
export function toIsoDate(value: string | undefined | null): string | null {
  if (!value) return null;
  const match = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysIn(month, isGregorianLeap(year))) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export interface SearchInput {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

/** Erreurs de l'écran de recherche, dans l'ordre d'affichage de `<html:errors/>`. */
export function validateSearch(input: SearchInput): string[] {
  const errors: string[] = [];
  if (!isBlank(input.number) && !/^D-[0-9]{4}$/.test(input.number)) {
    errors.push(MESSAGES.searchNumber);
  }
  if (!strutsAcceptsDate(input.filedFrom)) {
    errors.push(MESSAGES.searchFiledFrom);
  }
  if (!strutsAcceptsDate(input.filedTo)) {
    errors.push(MESSAGES.searchFiledTo);
  } else {
    // validwhen : comparaison seulement si les deux dates sont lisibles.
    const from = toIsoDate(input.filedFrom);
    const to = toIsoDate(input.filedTo);
    if (from !== null && to !== null && to < from) {
      errors.push(MESSAGES.searchRange);
    }
  }
  return errors;
}

/** Erreurs de la fiche dossier : au plus une par champ, demandeur d'abord. */
export function validateDossier(input: { applicant: string; subject: string }): string[] {
  const errors: string[] = [];
  if (isBlank(input.applicant)) errors.push(MESSAGES.applicantRequired);
  else if (input.applicant.length > APPLICANT_MAX) errors.push(MESSAGES.applicantMaxLength);
  if (isBlank(input.subject)) errors.push(MESSAGES.subjectRequired);
  else if (input.subject.length > SUBJECT_MAX) errors.push(MESSAGES.subjectMaxLength);
  return errors;
}
