import { ErrorScreen } from './components';
import { FicheScreen } from './FicheScreen';
import { RemiseScreen } from './RemiseScreen';
import { useRouter } from './router';
import { SearchScreen } from './SearchScreen';

export function App() {
  const { location } = useRouter();
  const number = new URLSearchParams(location.search).get('number') ?? '';
  // La clé recrée l'écran à chaque navigation, comme un chargement de page.
  switch (location.pathname) {
    case '/':
    case '/recherche.do':
      return <SearchScreen key={location.key} submitted={false} />;
    case '/rechercher.do':
      return <SearchScreen key={location.key} submitted />;
    case '/fiche.do':
      return <FicheScreen key={location.key} number={number} />;
    case '/remise.do':
      return <RemiseScreen key={location.key} number={number} />;
    default:
      return <ErrorScreen status={404} message="Page introuvable." />;
  }
}
