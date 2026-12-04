/**
 * Équivalent de `String.trim()` de Java : retire les caractères <= U+0020 et
 * seulement ceux-là (l'espace insécable, par exemple, n'est pas retiré).
 * C'est le sens de « vide » de la validation de l'application actuelle.
 */
export function javaTrim(value: string): string {
  return value.replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');
}

/** Vide, ou composé uniquement de blancs au sens de Java. */
export function isBlank(value: string): boolean {
  return javaTrim(value).length === 0;
}
