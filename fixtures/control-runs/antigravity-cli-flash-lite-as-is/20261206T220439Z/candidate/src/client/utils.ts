import { DossierStatus } from './types';

export function getStatusLabel(status: DossierStatus): string {
  switch (status) {
    case 'BROUILLON':
      return 'Brouillon';
    case 'EN_INSTRUCTION':
      return 'En instruction';
    case 'REMIS':
      return 'Remis';
    default:
      return status;
  }
}

export function formatDateToScreen(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function parseDateFromScreen(value: string): { iso: string; sortKey: number } | null {
  if (!value || typeof value !== 'string') return null;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  const iso = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
  const sortKey = year * 10000 + month * 100 + day;
  return { iso, sortKey };
}
