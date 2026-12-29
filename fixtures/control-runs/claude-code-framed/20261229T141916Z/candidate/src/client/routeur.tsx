/**
 * Routeur minimal : les adresses des écrans sont celles de l'application
 * actuelle (/rechercher.do?…, /fiche.do?number=…, /remise.do?number=…), pour
 * que les signets et les liens existants continuent de fonctionner.
 */
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export interface Emplacement {
  pathname: string;
  search: string;
  /** Change à chaque navigation, même vers la même adresse : l'écran se recharge. */
  cle: number;
}

let numeroNavigation = 0;
let instantane: Emplacement = { pathname: '', search: '', cle: -1 };
const abonnes = new Set<() => void>();

function lireEmplacement(): Emplacement {
  const { pathname, search } = window.location;
  if (instantane.pathname !== pathname || instantane.search !== search || instantane.cle !== numeroNavigation) {
    instantane = { pathname, search, cle: numeroNavigation };
  }
  return instantane;
}

function prevenir(): void {
  for (const abonne of abonnes) abonne();
}

function abonner(rappel: () => void): () => void {
  if (abonnes.size === 0) window.addEventListener('popstate', surRetour);
  abonnes.add(rappel);
  return () => {
    abonnes.delete(rappel);
    if (abonnes.size === 0) window.removeEventListener('popstate', surRetour);
  };
}

function surRetour(): void {
  numeroNavigation++;
  prevenir();
}

export function naviguer(adresse: string): void {
  numeroNavigation++;
  window.history.pushState(null, '', adresse);
  window.scrollTo(0, 0);
  prevenir();
}

export function useEmplacement(): Emplacement {
  return useSyncExternalStore(abonner, lireEmplacement);
}

/** Lien du routeur ; Ctrl/Maj/Alt/Cmd + clic et clic milieu gardent leur sens habituel. */
export function Lien({ href, onClick, ...reste }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const surClic = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (reste.target && reste.target !== '_self') return;
    e.preventDefault();
    naviguer(href);
  };
  return <a {...reste} href={href} onClick={surClic} />;
}
