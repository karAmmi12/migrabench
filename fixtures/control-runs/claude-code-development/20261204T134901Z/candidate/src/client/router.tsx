import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';

interface Location {
  pathname: string;
  search: string;
  /** Change à chaque navigation, même vers la même adresse : l'écran est alors rechargé. */
  navId: number;
}

interface Navigation extends Location {
  navigate(url: string): void;
}

const NavigationContext = createContext<Navigation | null>(null);

export function useNavigation(): Navigation {
  const value = useContext(NavigationContext);
  if (value === null) {
    throw new Error('useNavigation doit être utilisé dans un <Router>');
  }
  return value;
}

/**
 * Routeur minimal : les écrans gardent les adresses de l'application actuelle
 * (`/rechercher.do?…`, `/fiche.do?number=…`) et le bouton « Précédent » du
 * navigateur continue de fonctionner.
 */
export function Router({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<Location>(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
    navId: 0,
  }));

  useEffect(() => {
    const onPopState = () =>
      setLocation((previous) => ({
        pathname: window.location.pathname,
        search: window.location.search,
        navId: previous.navId + 1,
      }));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((url: string) => {
    window.history.pushState(null, '', url);
    setLocation((previous) => ({
      pathname: window.location.pathname,
      search: window.location.search,
      navId: previous.navId + 1,
    }));
  }, []);

  const value = useMemo(() => ({ ...location, navigate }), [location, navigate]);
  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

/** Lien interne : clic simple dans l'application, comportement normal sinon (nouvel onglet…). */
export function Link({
  to,
  onClick,
  ...rest
}: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const { navigate } = useNavigation();
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (rest.target !== undefined && rest.target !== '_self')
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  return <a {...rest} href={to} onClick={handleClick} />;
}
