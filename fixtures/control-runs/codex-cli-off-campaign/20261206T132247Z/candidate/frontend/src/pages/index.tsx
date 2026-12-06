import React from 'react';
import RecherchePage from './recherche/page';
import FichePage from './fiche/page';
import RemisePage from './remise/page';

interface AppProps {
  location?: any;
}

export default function App(props: AppProps) {
  const path = props.location ? (props.location.pathname || '/') : '/';
  
  let PageComponent: React.ReactElement;
  if (path === '/' || !path.includes('dossiers/')) {
    PageComponent = <RecherchePage />;
  } else if (path === '/dossiers/recherche') {
    PageComponent = <RecherchePage />;
  } else if (path === '/dossiers/fiche') {
    PageComponent = <FichePage />;
  } else if (path === '/dossiers/remise') {
    PageComponent = <RemisePage />;
  } else {
    const parts = path.split('/');
    if (parts.length >= 2 && parts[1] === 'dossiers' && parts[2]) {
      switch (parts[2]) {
        case 'recherche':
          PageComponent = <RecherchePage />;
          break;
        case 'fiche':
          PageComponent = <FichePage />;
          break;
        case 'remise':
          PageComponent = <RemisePage />;
          break;
        default:
          PageComponent = <RecherchePage />;
      }
    } else {
      PageComponent = <RecherchePage />;
    }
  }
  
  return (
    <>
      <div id="root">{PageComponent}</div>
    </>
  );
}
