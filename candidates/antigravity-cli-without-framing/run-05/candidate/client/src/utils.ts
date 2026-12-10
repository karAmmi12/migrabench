export function formatDateToScreen(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function parseScreenDate(screenDate: string): string | null {
  if (!screenDate || !screenDate.trim()) return null;
  const match = screenDate.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

export function isValidScreenDate(screenDate: string): boolean {
  if (!screenDate || !screenDate.trim()) return true;
  return parseScreenDate(screenDate) !== null;
}

export function getStatusLabel(status: string): string {
  switch (status) {
    case 'BROUILLON': return 'Brouillon';
    case 'EN_INSTRUCTION': return 'En instruction';
    case 'REMIS': return 'Remis';
    default: return status;
  }
}

export function isApplicantLocked(status: string): boolean {
  return status === 'EN_INSTRUCTION' || status === 'REMIS';
}

export function isSubjectLocked(status: string): boolean {
  return status === 'REMIS';
}

export function isEditable(status: string): boolean {
  return !isApplicantLocked(status) || !isSubjectLocked(status);
}

export function isSubmissionLinked(status: string): boolean {
  return status === 'EN_INSTRUCTION' || status === 'REMIS';
}
