/**
 * Comportements de la pile Java du legacy (Struts 1.3 + commons-validator),
 * reproduits à l'identique parce que les règles de saisie en dépendent. Chaque
 * fonction a été comparée à l'application actuelle (voir validation.test.ts).
 */

/** String.trim() de Java : retire les caractères <= U+0020 (pas les espaces Unicode). */
export function trimJava(valeur: string): string {
  let debut = 0;
  let fin = valeur.length;
  while (debut < fin && valeur.charCodeAt(debut) <= 0x20) debut++;
  while (fin > debut && valeur.charCodeAt(fin - 1) <= 0x20) fin--;
  return valeur.slice(debut, fin);
}

/** GenericValidator.isBlankOrNull : vide après trim() Java. */
export function estBlanc(valeur: string): boolean {
  return trimJava(valeur) === '';
}

export interface DateJJMMAAAA {
  annee: number;
  mois: number;
  jour: number;
}

function bissextileGregorien(annee: number): boolean {
  return annee % 4 === 0 && (annee % 100 !== 0 || annee % 400 === 0);
}

function joursDuMois(annee: number, mois: number, calendrierJavaCivil: boolean): number {
  if (mois === 2) {
    const bissextile = calendrierJavaCivil && annee < 1582 ? annee % 4 === 0 : bissextileGregorien(annee);
    return bissextile ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(mois) ? 30 : 31;
}

/**
 * ScreenDate.parseOrNull : « dd/MM/uuuu » strict, calendrier ISO proleptique
 * (DateTimeFormatter STRICT). Retourne null si la date est mal formée.
 */
export function analyserDateStricte(valeur: string): DateJJMMAAAA | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valeur);
  if (!m) return null;
  const jour = Number(m[1]);
  const mois = Number(m[2]);
  const annee = Number(m[3]);
  if (mois < 1 || mois > 12 || jour < 1 || jour > joursDuMois(annee, mois, false)) return null;
  return { annee, mois, jour };
}

/** Valeur d'un chiffre Unicode (Character.digit(c, 10)), ou -1. */
function valeurChiffre(point: number): number {
  const c = String.fromCodePoint(point);
  if (!/^\p{Nd}$/u.test(c)) return -1;
  let debut = point;
  while (debut > 0 && /^\p{Nd}$/u.test(String.fromCodePoint(debut - 1))) debut--;
  return (point - debut) % 10;
}

/**
 * Entier tel que le lit SimpleDateFormat (« dd », « MM », « yyyy » séparés
 * par des « / ») : espaces et tabulations de tête ignorés, chiffres
 * Unicode acceptés, arrêt au premier autre caractère. Un signe est refusé :
 * un jour, un mois ou une année négatifs sont de toute façon invalides.
 */
function lireEntier(texte: string, debut: number): { valeur: number; fin: number } | null {
  let i = debut;
  while (i < texte.length && (texte[i] === ' ' || texte[i] === '\t')) i++;
  let valeur = 0;
  let chiffres = 0;
  while (i < texte.length) {
    const point = texte.codePointAt(i);
    if (point === undefined) break;
    const chiffre = valeurChiffre(point);
    if (chiffre < 0) break;
    valeur = Math.min(valeur * 10 + chiffre, Number.MAX_SAFE_INTEGER);
    chiffres++;
    i += point > 0xffff ? 2 : 1;
  }
  return chiffres === 0 ? null : { valeur, fin: i };
}

/**
 * Validateur « date » de Struts avec datePatternStrict=dd/MM/yyyy
 * (commons-validator DateValidator.isValid(valeur, motif, strict=true)) :
 * SimpleDateFormat non indulgent, qui lit un PRÉFIXE de la saisie, puis
 * contrôle que la saisie fait exactement la longueur du motif (10).
 * Conséquences reproduites : « 1/1/2024xx » est acceptée, « 1/1/2024 » ne
 * l'est pas ; l'année 0 est refusée ; avant 1582 le calendrier est julien.
 */
export function dateAccepteeParStruts(valeur: string): boolean {
  if (valeur.length !== 10) return false;
  const jour = lireEntier(valeur, 0);
  if (!jour || valeur[jour.fin] !== '/') return false;
  const mois = lireEntier(valeur, jour.fin + 1);
  if (!mois || valeur[mois.fin] !== '/') return false;
  const annee = lireEntier(valeur, mois.fin + 1);
  if (!annee) return false;
  if (annee.valeur < 1 || annee.valeur > 292278994) return false;
  if (mois.valeur < 1 || mois.valeur > 12) return false;
  if (jour.valeur < 1 || jour.valeur > joursDuMois(annee.valeur, mois.valeur, true)) return false;
  // Octobre 1582 : les jours 5 à 14 n'existent pas (passage au calendrier grégorien).
  if (annee.valeur === 1582 && mois.valeur === 10 && jour.valeur >= 5 && jour.valeur <= 14) return false;
  return true;
}
