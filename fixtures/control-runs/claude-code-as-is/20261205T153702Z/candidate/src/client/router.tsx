/**
 * Routage minimal sous les adresses du legacy (/recherche.do, /fiche.do?number=…).
 * Chaque navigation, y compris vers la même adresse ou par Précédent/Suivant,
 * produit une clé neuve : l'écran est alors recréé, comme une page rechargée.
 */
import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from 'react';

export interface Loc {
  pathname: string;
  search: string;
  key: number;
}

let counter = 0;
const listeners = new Set<() => void>();

function read(): Loc {
  return { pathname: window.location.pathname, search: window.location.search, key: counter };
}

let current: Loc | null = null;

function snapshot(): Loc {
  if (current === null) current = read();
  return current;
}

function emit(): void {
  counter += 1;
  current = read();
  listeners.forEach((l) => l());
}

let listening = false;

function subscribe(listener: () => void): () => void {
  if (!listening) {
    window.addEventListener('popstate', emit);
    listening = true;
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocation(): Loc {
  return useSyncExternalStore(subscribe, snapshot);
}

export function navigate(url: string): void {
  window.history.pushState(null, '', url);
  emit();
}

/** Lien ordinaire (clic droit, nouvel onglet, Ctrl+clic comme avant) ; seul le clic simple est pris en charge ici. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (rest.target && rest.target !== '_self')
    ) {
      return;
    }
    event.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={handle} {...rest} />;
}
