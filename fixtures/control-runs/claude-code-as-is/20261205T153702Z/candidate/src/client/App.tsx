import { useLocation } from './router';
import { Fiche } from './screens/Fiche';
import { Recherche } from './screens/Recherche';
import { Remise } from './screens/Remise';
import { Screen } from './ui';

/** Les trois écrans, sous les adresses du legacy. */
export function App() {
  const { pathname, search, key } = useLocation();
  const params = new URLSearchParams(search);
  // La clé change à chaque navigation : l'écran repart d'un état neuf, comme une page rechargée.
  switch (pathname) {
    case '/':
    case '/index.jsp':
    case '/recherche.do':
      return <Recherche key={key} params={null} />;
    case '/rechercher.do':
      return <Recherche key={key} params={params} />;
    case '/fiche.do':
      return <Fiche key={key} number={params.get('number') ?? ''} />;
    case '/remise.do':
      return <Remise key={key} number={params.get('number') ?? ''} />;
    default:
      return (
        <Screen title="Page introuvable">
          <tr>
            <td>
              <p>Page introuvable.</p>
            </td>
          </tr>
        </Screen>
      );
  }
}
