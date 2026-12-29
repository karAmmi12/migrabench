import { getMessage } from './messages';

export function parseStrictDate(value: string): Date | null {
  if (!value || !value.trim()) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const [j, mo, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(a, mo - 1, j);
  return d.getFullYear() === a && d.getMonth() === mo - 1 && d.getDate() === j ? d : null;
}

export function dateToSortableKey(value: string): string | null {
  const d = parseStrictDate(value);
  if (!d) return null;
  return String(d.getFullYear()) +
    String(d.getMonth() + 1).padStart(2, '0') +
    String(d.getDate()).padStart(2, '0');
}

export function validateSearch(values: {
  number?: string;
  applicant?: string;
  status?: string;
  filedFrom?: string;
  filedTo?: string;
}): string[] {
  const errors: string[] = [];

  // number mask: ^D-[0-9]{4}$
  if (values.number && values.number.trim() !== '') {
    const mask = /^D-[0-9]{4}$/;
    if (!mask.test(values.number.trim())) {
      errors.push(getMessage('errors.search.number.mask'));
    }
  }

  let fromValid = true;
  let toValid = true;

  if (values.filedFrom && values.filedFrom.trim() !== '') {
    if (!parseStrictDate(values.filedFrom)) {
      errors.push(getMessage('errors.search.filedFrom.date'));
      fromValid = false;
    }
  }

  if (values.filedTo && values.filedTo.trim() !== '') {
    if (!parseStrictDate(values.filedTo)) {
      errors.push(getMessage('errors.search.filedTo.date'));
      toValid = false;
    }
  }

  // validwhen: filedToKey >= filedFromKey if both present and valid
  if (fromValid && toValid && values.filedFrom && values.filedFrom.trim() !== '' && values.filedTo && values.filedTo.trim() !== '') {
    const fromKey = dateToSortableKey(values.filedFrom);
    const toKey = dateToSortableKey(values.filedTo);
    if (fromKey && toKey && toKey < fromKey) {
      errors.push(getMessage('errors.search.filedTo.validwhen'));
    }
  }

  return errors;
}

export function validateDossier(values: { applicant: string; subject: string }): string[] {
  const errors: string[] = [];

  // applicant: required, maxlength 80
  if (!values.applicant || values.applicant.trim() === '') {
    errors.push(getMessage('errors.sheet.applicant.required'));
  } else if (values.applicant.length > 80) {
    errors.push(getMessage('errors.sheet.applicant.maxlength'));
  }

  // subject: required, maxlength 200
  if (!values.subject || values.subject.trim() === '') {
    errors.push(getMessage('errors.sheet.subject.required'));
  } else if (values.subject.length > 200) {
    errors.push(getMessage('errors.sheet.subject.maxlength'));
  }

  return errors;
}
