import { useSyncExternalStore } from "react";

/**
 * Routage minimal sur l'historique du navigateur. Les adresses sont celles de
 * l'application actuelle (/fiche.do?number=D-0001…), pour que les signets et
 * les liens existants continuent de fonctionner.
 */
export interface Place {
  pathname: string;
  search: string;
  /** Change à chaque navigation, même vers la même adresse (l'écran est alors rechargé). */
  id: number;
}

let place: Place = { pathname: location.pathname, search: location.search, id: 0 };
const listeners = new Set<() => void>();

function refresh(): void {
  place = { pathname: location.pathname, search: location.search, id: place.id + 1 };
  for (const listener of listeners) listener();
}

window.addEventListener("popstate", refresh);

export function navigate(url: string): void {
  history.pushState(null, "", url);
  window.scrollTo(0, 0);
  refresh();
}

export function usePlace(): Place {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => place,
  );
}
