import { isValidScreenDate, parseDateToIso } from './date.js';

export interface SearchFormValues {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

export interface DossierFormValues {
  applicant: string;
  subject: string;
}

export function validateSearchForm(values: SearchFormValues): string[] {
  const errors: string[] = [];

  if (values.number && values.number.trim() !== '') {
    const numberRegex = /^D-[0-9]{4}$/;
    if (!numberRegex.test(values.number.trim())) {
      errors.push("Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.");
    }
  }

  let filedFromIso: string | null = null;
  if (values.filedFrom && values.filedFrom.trim() !== '') {
    filedFromIso = parseDateToIso(values.filedFrom);
    if (!filedFromIso) {
      errors.push("La date « Déposé du » doit être au format jj/mm/aaaa.");
    }
  }

  let filedToIso: string | null = null;
  if (values.filedTo && values.filedTo.trim() !== '') {
    filedToIso = parseDateToIso(values.filedTo);
    if (!filedToIso) {
      errors.push("La date « Déposé au » doit être au format jj/mm/aaaa.");
    }
  }

  // validwhen test: ((filedFromKey == null) or ((filedToKey == null) or (filedToKey >= filedFromKey)))
  if (filedFromIso && filedToIso) {
    if (filedToIso < filedFromIso) {
      errors.push("La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».");
    }
  }

  return errors;
}

export function validateDossierForm(values: DossierFormValues): string[] {
  const errors: string[] = [];

  const applicant = values.applicant ?? '';
  if (applicant.trim() === '') {
    errors.push("Le demandeur est obligatoire.");
  } else if (applicant.length > 80) {
    errors.push("Le demandeur doit faire 80 caractères au plus.");
  }

  const subject = values.subject ?? '';
  if (subject.trim() === '') {
    errors.push("L'objet est obligatoire.");
  } else if (subject.length > 200) {
    errors.push("L'objet doit faire 200 caractères au plus.");
  }

  return errors;
}
