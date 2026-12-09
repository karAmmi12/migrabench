/** aaaa-mm-jj → jj/mm/aaaa, sans passer par `Date` (pas de décalage de fuseau). */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}
