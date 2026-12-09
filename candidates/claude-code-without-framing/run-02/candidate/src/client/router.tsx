import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';

/**
 * Routeur minimal : les adresses de l'application actuelle (/recherche.do,
 * /rechercher.do, /fiche.do, /remise.do) restent valables. Chaque navigation
 * reçoit une clé nouvelle : comme un chargement de page, elle recrée l'écran
 * (champs relus, focus initial, données relues).
 */
export interface Location {
  pathname: string;
  search: string;
  key: number;
}

interface RouterValue {
  location: Location;
  navigate: (url: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const counter = useRef(0);
  const read = useCallback(
    (): Location => ({
      pathname: window.location.pathname,
      search: window.location.search,
      key: ++counter.current,
    }),
    [],
  );
  const [location, setLocation] = useState<Location>(read);

  useEffect(() => {
    const onPop = () => setLocation(read());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [read]);

  const navigate = useCallback(
    (url: string, options?: { replace?: boolean }) => {
      if (options?.replace) {
        window.history.replaceState(null, '', url);
      } else {
        window.history.pushState(null, '', url);
      }
      setLocation(read());
    },
    [read],
  );

  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext);
  if (!value) {
    throw new Error('useRouter hors de RouterProvider');
  }
  return value;
}

/** Lien ordinaire (ouverture dans un nouvel onglet, copie d'adresse…) qui évite le rechargement. */
export function Link({
  href,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const { navigate } = useRouter();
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
