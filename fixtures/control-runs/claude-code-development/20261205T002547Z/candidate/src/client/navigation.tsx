import { createContext, useContext, type MouseEvent, type ReactNode } from 'react';
import type { ApiError } from './api.js';

export interface Navigation {
  /** Change d'écran : l'adresse est celle de l'application actuelle (fiche.do?number=…). */
  navigate(url: string): void;
  /** Remplace l'écran par la page d'erreur HTTP. */
  fail(error: ApiError): void;
}

export const NavigationContext = createContext<Navigation>({
  navigate: () => undefined,
  fail: () => undefined,
});

export const useNavigation = (): Navigation => useContext(NavigationContext);

/** Lien interne : un clic simple change d'écran sans recharger, les autres gestes restent ceux du navigateur. */
export function Link({ href, children }: { href: string; children: ReactNode }) {
  const { navigate } = useNavigation();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(href);
  };
  return (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  );
}
