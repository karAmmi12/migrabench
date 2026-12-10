import { ErrorView } from './components/Frame.js';
import { SearchPage } from './pages/SearchPage.js';
import { SheetPage } from './pages/SheetPage.js';
import { SubmissionPage } from './pages/SubmissionPage.js';
import { useLocation } from './router.js';

export function App() {
  const { pathname, search, nav } = useLocation();
  const number = new URLSearchParams(search).get('number');
  // `key` : chaque navigation recharge l'écran, comme une page qui se rouvre.
  const key = `${nav}:${pathname}${search}`;

  switch (pathname) {
    case '/':
    case '/recherche.do':
      return <SearchPage key={key} runSearch={false} query={search} />;
    case '/rechercher.do':
      return <SearchPage key={key} runSearch query={search} />;
    case '/fiche.do':
      return <SheetPage key={key} number={number} />;
    case '/remise.do':
      return <SubmissionPage key={key} number={number} />;
    default:
      return <ErrorView status={404} message="Cette page n’existe pas." />;
  }
}
