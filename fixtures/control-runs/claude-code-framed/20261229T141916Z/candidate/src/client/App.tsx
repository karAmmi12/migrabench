import { PageErreurHttp } from './composants/PageErreurHttp.js';
import type { ServeurDossiers } from './api/serveur.js';
import { Fiche } from './ecrans/fiche/Fiche.js';
import { Recherche } from './ecrans/recherche/Recherche.js';
import { Remise } from './ecrans/remise/Remise.js';
import { useEmplacement } from './routeur.js';

/**
 * Les adresses sont celles de l'application actuelle. Chaque navigation
 * recrée l'écran (clé du routeur), comme le rechargement d'une page.
 */
export function App({ api }: { api: ServeurDossiers }) {
  const { pathname, search, cle } = useEmplacement();
  const numero = new URLSearchParams(search).get('number') ?? '';
  switch (pathname) {
    case '/':
    case '/index.jsp':
    case '/recherche.do':
    case '/rechercher.do':
      return <Recherche key={cle} api={api} pathname={pathname} search={search} />;
    case '/fiche.do':
      return numero === '' ? <PageErreurHttp status={404} /> : <Fiche key={cle} api={api} numero={numero} />;
    case '/remise.do':
      return numero === '' ? <PageErreurHttp status={404} /> : <Remise key={cle} api={api} numero={numero} />;
    default:
      return <PageErreurHttp status={404} />;
  }
}
