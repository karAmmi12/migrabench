/**
 * Règles de saisie de validation.xml. L'API interne ne les applique pas
 * (« les règles de saisie vivent seulement dans validation.xml ») : la couche
 * serveur est donc le seul endroit où elles tiennent, quel que soit le front.
 */
import { screenToIso, validatorAcceptsDate } from './dates.js';
import { APPLICANT_MAX_LENGTH, MESSAGES, SUBJECT_MAX_LENGTH } from './messages.js';

/**
 * `GenericValidator.isBlankOrNull` : `String.trim()` de Java retire les
 * caractères <= U+0020, pas toutes les espaces Unicode.
 */
export function isBlank(value: string): boolean {
  return /^[\u0000- ]*$/.test(value);
}

export interface SearchInput {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

/**
 * Écran 1. Tous les champs sont facultatifs ; un champ vide ou blanc n'est
 * jamais refusé. Au plus un message par champ (la première règle en échec),
 * dans l'ordre numéro, « Déposé du », « Déposé au ».
 */
export function validateSearch(input: SearchInput): string[] {
  const errors: string[] = [];

  if (!isBlank(input.number) && !/^D-[0-9]{4}$/.test(input.number)) {
    errors.push(MESSAGES.searchNumberMask);
  }

  if (!isBlank(input.filedFrom) && !validatorAcceptsDate(input.filedFrom)) {
    errors.push(MESSAGES.searchFiledFromDate);
  }

  if (!isBlank(input.filedTo)) {
    if (!validatorAcceptsDate(input.filedTo)) {
      errors.push(MESSAGES.searchFiledToDate);
    } else {
      // Clés aaaammjj : null si la date est vide ou mal formée (pas de refus alors).
      const from = screenToIso(input.filedFrom);
      const to = screenToIso(input.filedTo);
      if (from !== null && to !== null && to < from) {
        errors.push(MESSAGES.searchFiledToOrder);
      }
    }
  }

  return errors;
}

/** Écran 2. Demandeur puis objet : obligatoire, puis longueur maximale. */
export function validateSheet(input: { applicant: string; subject: string }): string[] {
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
