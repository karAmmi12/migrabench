import { useCallback, useEffect, useRef, useState } from 'react';
import { SEARCH_FIELDS, type ScreenData, type SearchValues } from '../shared/dossier.js';
import { ApiError, loadScreen } from './api.js';
import { NavigationContext, type Navigation } from './navigation.js';
import { ErrorScreen } from './screens/ErrorScreen.js';
import { Fiche } from './screens/Fiche.js';
import { Remise } from './screens/Remise.js';
import { Search } from './screens/Search.js';

export interface Boot {
  url: string;
  screen: ScreenData;
}

type Shown = { id: number; url: URL } & ({ screen: ScreenData } | { error: ApiError });

const currentUrl = (): URL => new URL(window.location.href);

/** Les valeurs saisies ne reviennent dans le formulaire que pour /rechercher.do. */
function searchValues(url: URL): SearchValues {
  const values = {} as SearchValues;
  for (const field of SEARCH_FIELDS) {
    values[field] = url.pathname === '/rechercher.do' ? (url.searchParams.get(field) ?? '') : '';
  }
  return values;
}

export function App({ boot }: { boot: Boot | null }) {
  const counter = useRef(0);
  const latest = useRef(0);
  const [shown, setShown] = useState<Shown | null>(() =>
    boot && boot.url === window.location.pathname + window.location.search
      ? { id: 0, url: currentUrl(), screen: boot.screen }
      : null,
  );

  const show = useCallback((url: URL) => {
    const id = ++counter.current;
    latest.current = id;
    loadScreen(url).then(
      (screen) => {
        if (latest.current === id) setShown({ id, url, screen });
      },
      (error: unknown) => {
        if (latest.current === id) setShown({ id, url, error: error instanceof ApiError ? error : new ApiError(500, '') });
      },
    );
  }, []);

  useEffect(() => {
    if (shown === null) {
      show(currentUrl());
    }
    const onPopState = () => show(currentUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const navigation: Navigation = {
    navigate: (href) => {
      const url = new URL(href, window.location.href);
      const same = url.pathname + url.search === window.location.pathname + window.location.search;
      window.history[same ? 'replaceState' : 'pushState'](null, '', url);
      show(url);
    },
    fail: (error) => {
      const id = ++counter.current;
      latest.current = id;
      setShown({ id, url: currentUrl(), error });
    },
  };

  if (shown === null) {
    return null;
  }

  let screen;
  if ('error' in shown) {
    screen = <ErrorScreen status={shown.error.status} message={shown.error.message} />;
  } else {
    const data = shown.screen;
    switch (data.kind) {
      case 'search':
        screen = <Search values={searchValues(shown.url)} errors={data.errors} results={data.results} />;
        break;
      case 'fiche':
        screen = <Fiche dossier={data.dossier} />;
        break;
      case 'remise':
        screen = <Remise dossier={data.dossier} canSubmit={data.canSubmit} />;
        break;
    }
  }

  // Une clé par affichage : chaque écran repart des données reçues, comme une page rechargée.
  return (
    <NavigationContext.Provider value={navigation}>
      <div key={shown.id}>{screen}</div>
    </NavigationContext.Provider>
  );
}
