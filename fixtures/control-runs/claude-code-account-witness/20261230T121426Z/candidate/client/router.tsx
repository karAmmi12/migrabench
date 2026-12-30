import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/**
 * Routage minimal : les écrans gardent les adresses du legacy
 * (/recherche.do, /rechercher.do?…, /fiche.do?number=…, /remise.do?number=…).
 * `nonce` change à chaque navigation, même vers la même adresse : comme un
 * rechargement de page, l'écran repart de zéro.
 */
export interface Location {
  pathname: string;
  search: string;
  nonce: number;
}

let current: Location = { pathname: window.location.pathname, search: window.location.search, nonce: 0 };
const listeners = new Set<() => void>();

function sync(): void {
  current = { pathname: window.location.pathname, search: window.location.search, nonce: current.nonce + 1 };
  listeners.forEach((listener) => listener());
}

window.addEventListener('popstate', sync);

export function navigate(url: string, options: { replace?: boolean } = {}): void {
  if (options.replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  window.scrollTo(0, 0);
  sync();
}

export function useLocation(): Location {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

/** Lien ordinaire (clic droit, nouvel onglet, clavier) qui navigue sans recharger. */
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
