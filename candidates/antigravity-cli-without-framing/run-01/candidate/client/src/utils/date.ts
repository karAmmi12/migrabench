/**
 * Convert ISO date (YYYY-MM-DD) to screen format (jj/mm/aaaa).
 */
export function formatDateToScreen(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

/**
 * Convert screen format (jj/mm/aaaa) to ISO date (YYYY-MM-DD).
 * Returns null if invalid.
 */
export function parseDateToIso(screenDate: string): string | null {
  if (!screenDate || !screenDate.trim()) return null;
  const match = screenDate.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const d = parseInt(day, 10);
  const m = parseInt(month, 10);
  const y = parseInt(year, 10);

  // Validate calendar date
  const dateObj = new Date(y, m - 1, d);
  if (
    dateObj.getFullYear() !== y ||
    dateObj.getMonth() !== m - 1 ||
    dateObj.getDate() !== d
  ) {
    return null;
  }

  return `${year}-${month}-${day}`;
}

/**
 * Validate screen date format (jj/mm/aaaa).
 */
export function isValidScreenDate(screenDate: string): boolean {
  return parseDateToIso(screenDate) !== null;
}
