import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/**
 * Routeur minimal : quatre écrans, adresses du legacy (`/fiche.do?number=…`).
 * `key` change à chaque navigation, même vers la même adresse, comme un
 * rechargement de page : un nouveau clic sur « Rechercher » relance la recherche.
 */
export interface Location {
  pathname: string;
  search: string;
  key: number;
}

let current: Location = { pathname: window.location.pathname, search: window.location.search, key: 0 };
const listeners = new Set<() => void>();

function sync(): void {
  current = { pathname: window.location.pathname, search: window.location.search, key: current.key + 1 };
  listeners.forEach((listener) => listener());
}

window.addEventListener('popstate', sync);

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace) {
    window.history.replaceState(null, '', to);
  } else {
    window.history.pushState(null, '', to);
    // Une page rechargée s'ouvre en haut.
    window.scrollTo(0, 0);
  }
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

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      rest.target === '_blank'
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  return <a {...rest} href={to} onClick={handleClick} />;
}
