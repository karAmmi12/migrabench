import { FicheScreen } from './screens/Fiche.tsx';
import { Problem } from './screens/Missing.tsx';
import { RemiseScreen } from './screens/Remise.tsx';
import { SearchScreen } from './screens/Search.tsx';
import { useLocation } from './router.tsx';

export function App() {
  const { pathname, search, nonce } = useLocation();
  const number = new URLSearchParams(search).get('number') ?? '';
  // `key` : chaque navigation repart d'un écran neuf, comme un chargement de page.
  switch (pathname) {
    case '/':
    case '/index.jsp':
    case '/recherche.do':
      return <SearchScreen key={nonce} search="" submitted={false} />;
    case '/rechercher.do':
      return <SearchScreen key={nonce} search={search} submitted />;
    case '/fiche.do':
      return <FicheScreen key={nonce} number={number} />;
    case '/remise.do':
      return <RemiseScreen key={nonce} number={number} />;
    default:
      return <Problem title="Page introuvable" message="Page introuvable" />;
  }
}
