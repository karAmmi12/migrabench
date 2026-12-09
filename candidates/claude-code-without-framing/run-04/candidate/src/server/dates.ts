/**
 * Dates de l'écran : jj/mm/aaaa. Tout est fait sur les chaînes, sans `Date`,
 * pour qu'aucun fuseau horaire ne puisse décaler un jour.
 */

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (lengths[month - 1] ?? 0);
}

/** aaaa-mm-jj (API) vers jj/mm/aaaa (écran). */
export function isoToScreen(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/**
 * Date saisie lue comme le fait `ScreenDate.parseOrNull` du legacy
 * (jj/MM/aaaa strict : deux chiffres, deux chiffres, quatre chiffres) :
 * la date en aaaa-mm-jj, ou `null` si elle est vide ou mal formée.
 */
export function screenToIso(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isRealDate(year, month, day) ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Règle `date` (datePatternStrict dd/MM/yyyy) de validation.xml, telle que la
 * joue commons-validator : `SimpleDateFormat` non indulgent suivi d'un
 * contrôle de longueur égale à celle du motif (10). Elle est donc un peu plus
 * large que `screenToIso` : « 001/1/2024 » passe ici, puis la date est
 * ignorée par la recherche. On le reproduit tel quel.
 */
export function validatorAcceptsDate(value: string): boolean {
  if (value.length !== 'dd/MM/yyyy'.length) return false;
  const m = /^(\d+)\/(\d+)\/(\d+)$/.exec(value);
  if (!m) return false;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return year >= 1 && isRealDate(year, month, day);
}
