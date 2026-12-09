/**
 * Dates des écrans : jj/mm/aaaa. Reproduit ScreenDate.java et les règles
 * « date » de commons-validator (SimpleDateFormat non indulgent, longueur
 * stricte) de l'application actuelle.
 */

function isLeapYear(year: number): boolean {
  // GregorianCalendar : calendrier julien avant 1582.
  if (year <= 1582) {
    return year % 4 === 0;
  }
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * Règle « date » de validation.xml : datePatternStrict dd/MM/yyyy. Une valeur
 * vide (ou faite d'espaces) est acceptée. SimpleDateFormat lit un préfixe de
 * la saisie, puis la longueur doit être celle du motif (10).
 */
export function isValidScreenDate(value: string): boolean {
  if (javaTrim(value).length === 0) {
    return true;
  }
  const match = /^\s*(\d+)\/\s*(\d+)\/\s*(\d+)/.exec(value);
  if (!match) {
    return false;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return false;
  }
  return value.length === 'dd/MM/yyyy'.length;
}

/**
 * Clé aaaammjj d'une date saisie, ou null si elle est vide ou mal formée
 * (analyse stricte dd/MM/uuuu de ScreenDate.parseOrNull).
 */
export function screenDateKey(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const match = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/.exec(value);
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  // Calendrier ISO proleptique, comme java.time.
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const max = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  if (month < 1 || month > 12 || day < 1 || day > max) {
    return null;
  }
  return `${match[3]}${match[2]}${match[1]}`;
}

/** aaaammjj → aaaa-mm-jj, format de l'API interne. */
export function keyToIso(key: string): string {
  return `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
}

/** aaaa-mm-jj (API interne) → jj/mm/aaaa (écrans). */
export function isoToScreen(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** String.trim() de Java : retire les caractères <= U+0020, pas les espaces Unicode. */
export function javaTrim(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');
}
