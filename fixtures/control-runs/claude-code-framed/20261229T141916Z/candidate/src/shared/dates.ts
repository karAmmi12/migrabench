/**
 * Dates affichées jj/mm/aaaa, reçues de l'API interne en aaaa-mm-jj.
 * Pas de `Date` : un fuseau horaire décalerait le jour.
 */
export function formaterDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}
