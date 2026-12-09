import {
  APPLICANT_MAX_LENGTH,
  MESSAGES,
  SUBJECT_MAX_LENGTH,
} from './messages.js';
import { isValidScreenDate, javaTrim, screenDateKey } from './screenDate.js';
import type { SearchQuery, SheetInput } from './types.js';

/**
 * Règles de saisie de validation.xml. L'API interne ne les applique pas :
 * c'est la couche serveur qui les fait respecter. Les messages sortent dans
 * l'ordre des champs, comme <html:errors/>.
 */

const NUMBER_MASK = /^D-[0-9]{4}$/;

export function validateSearch(query: SearchQuery): string[] {
  const errors: string[] = [];

  if (javaTrim(query.number).length > 0 && !NUMBER_MASK.test(query.number)) {
    errors.push(MESSAGES.searchNumberMask);
  }
  if (!isValidScreenDate(query.filedFrom)) {
    errors.push(MESSAGES.searchFiledFromDate);
  }
  if (!isValidScreenDate(query.filedTo)) {
    errors.push(MESSAGES.searchFiledToDate);
  } else {
    // validwhen : comparaison des clés aaaammjj, nulles si date vide ou mal formée.
    const from = screenDateKey(query.filedFrom);
    const to = screenDateKey(query.filedTo);
    if (!(from === null || to === null || to >= from)) {
      errors.push(MESSAGES.searchFiledToOrder);
    }
  }
  return errors;
}

export function validateSheet(input: SheetInput): string[] {
  const errors: string[] = [];
  errors.push(
    ...validateText(
      input.applicant,
      APPLICANT_MAX_LENGTH,
      MESSAGES.sheetApplicantRequired,
      MESSAGES.sheetApplicantMaxLength,
    ),
  );
  errors.push(
    ...validateText(
      input.subject,
      SUBJECT_MAX_LENGTH,
      MESSAGES.sheetSubjectRequired,
      MESSAGES.sheetSubjectMaxLength,
    ),
  );
  return errors;
}

/** required puis maxlength : la première règle refusée arrête le champ. */
function validateText(value: string, max: number, required: string, tooLong: string): string[] {
  if (javaTrim(value).length === 0) {
    return [required];
  }
  // String.length() de Java compte comme `length` en JavaScript : unités UTF-16.
  if (value.length > max) {
    return [tooLong];
  }
  return [];
}
