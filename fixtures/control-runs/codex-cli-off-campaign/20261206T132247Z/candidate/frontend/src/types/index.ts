export interface SearchCriteria { number?: string; applicant?: string; status?: string | null; filedFrom?: string | null; filedTo?: string | null; }

export type StatusValue = { value: string | null; label: string };

const STATUS_OPTIONS: StatusValue[] = [
  { value: null, label: 'Tous' },
  { value: 'BROUILLON', label: 'Brouillon' },
  { value: 'EN_INSTRUCTION', label: 'En instruction' },
  { value: 'REMIS', label: 'Remis' }
];

export function filedFromKey(value?: string): string | null {
  if (!value || value === '') return null;
  const parts = value.split('-');
  if (parts.length >= 2) {
    const day = parseInt(parts[1]) || 1;
    const month = parseInt(parts[2]) || 1;
    const year = parseInt(parts[3]) || new Date().getFullYear();
    return String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + '/' + String(year).slice(-4);
  }
  return null;
}

export function filedToKey(value?: string): string | null {
  if (!value || value === '') return null;
  const parts = value.split('-');
  if (parts.length >= 2) {
    const day = parseInt(parts[1]) || 1;
    const month = parseInt(parts[2]) || 1;
    const year = parseInt(parts[3]) || new Date().getFullYear();
    return String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + '/' + String(year).slice(-4);
  }
  return null;
}

export function getDateFormat(dateStr?: string): string {
  if (!dateStr || dateStr === '') return '';
  const parts = dateStr.split('-');
  const day = parseInt(parts[0]) || 1;
  const month = parseInt(parts[1]) || 1;
  const year = parseInt(parts[2]).slice(-4);
  return String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + '/' + String(year);
}

export function parseDateFormat(dateStr?: string): string | null {
  if (!dateStr || !dateStr) return null;
  const parts = dateStr.split('-');
  try {
    const day = parseInt(parts[0]);
    const month = parseInt(parts[1]);
    const year = parseInt(parts[2]).slice(-4);
    return String(day).padStart(2, '0') + '/' + String(month).padStart(2, '0') + '/' + String(year);
  } catch (e) {
    return null;
  }
}
