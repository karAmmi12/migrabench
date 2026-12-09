import { FicheScreen } from './screens/FicheScreen';
import { RechercheScreen } from './screens/RechercheScreen';
import { RemiseScreen } from './screens/RemiseScreen';
import { useLocation } from './router';
import { ErrorPage } from './components';
import { ApiError } from './api';

export function App() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  // Struts ne lit que le premier exemplaire d'un paramètre ; URLSearchParams.get fait de même.
  const number = params.get('number') ?? '';

  switch (location.pathname) {
    case '/':
    case '/index.jsp':
    case '/recherche.do':
      return <RechercheScreen key={location.key} search={null} />;
    case '/rechercher.do':
      return <RechercheScreen key={location.key} search={location.search} />;
    case '/fiche.do':
      return <FicheScreen key={`${location.key}`} number={number} />;
    case '/remise.do':
      return <RemiseScreen key={`${location.key}`} number={number} />;
    default:
      return <ErrorPage error={new ApiError(404, '')} />;
  }
}
