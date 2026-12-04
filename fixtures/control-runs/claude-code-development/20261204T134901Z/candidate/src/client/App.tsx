import { FicheScreen } from './FicheScreen';
import { RemiseScreen } from './RemiseScreen';
import { useNavigation } from './router';
import { SearchScreen } from './SearchScreen';
import { ErrorScreen } from './Screen';

/** Chaque navigation recrée l'écran, comme un chargement de page : focus et données repartent de zéro. */
export function App() {
  const { pathname, navId } = useNavigation();
  const key = `${navId}:${pathname}`;
  switch (pathname) {
    case '/':
    case '/index.jsp':
    case '/recherche.do':
    case '/rechercher.do':
      return <SearchScreen key={key} />;
    case '/fiche.do':
      return <FicheScreen key={key} />;
    case '/remise.do':
      return <RemiseScreen key={key} />;
    default:
      return <ErrorScreen status={404} message="Page introuvable." />;
  }
}
