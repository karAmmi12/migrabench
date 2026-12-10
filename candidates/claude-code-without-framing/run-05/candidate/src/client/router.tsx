import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/**
 * Routeur minimal sur l'historique du navigateur. Les adresses sont celles
 * des écrans actuels (`/rechercher.do?…`, `/fiche.do?number=…`), pour que les
 * favoris et les liens enregistrés par les utilisateurs continuent de marcher.
 */
export interface Loc {
  pathname: string;
  search: string;
  /** Change à chaque navigation, même vers la même adresse : l'écran est rechargé. */
  nav: number;
}

let nav = 0;
let cached: Loc | null = null;
const listeners = new Set<() => void>();

function snapshot(): Loc {
  const { pathname, search } = window.location;
  if (!cached || cached.pathname !== pathname || cached.search !== search || cached.nav !== nav) {
    cached = { pathname, search, nav };
  }
  return cached;
}

function emit(): void {
  nav += 1;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('popstate', emit);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('popstate', emit);
  };
}

export function useLocation(): Loc {
  return useSyncExternalStore(subscribe, snapshot);
}

export function navigate(url: string): void {
  window.history.pushState(null, '', url);
  window.scrollTo(0, 0);
  emit();
}

/** Lien interne : navigation sans rechargement, sauf clic modifié (nouvel onglet…). */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (rest.target && rest.target !== '_self') return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={handle} {...rest} />;
}
