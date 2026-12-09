import React, { useState, useEffect } from 'react';
import { SearchScreen } from './components/SearchScreen';
import { FicheScreen } from './components/FicheScreen';
import { RemiseScreen } from './components/RemiseScreen';
import { SessionInfo } from './types';

export const App: React.FC = () => {
  const [currentPath, setCurrentPath] = useState(window.location.pathname + window.location.search);
  const [session, setSession] = useState<SessionInfo | null>(null);

  useEffect(() => {
    // Fetch session / user role info
    fetch('/api/session')
      .then(res => res.json())
      .then(data => setSession(data))
      .catch(err => console.error('Failed to fetch session', err));
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setCurrentPath(path);
  };

  const parseUrl = (path: string) => {
    const [pathname, search] = path.split('?');
    const params = new URLSearchParams(search);
    return { pathname, params };
  };

  const { pathname, params } = parseUrl(currentPath);
  const number = params.get('number') || '';

  return (
    <div>
      {/* Navigation bar or links if desired, or direct screens */}
      {pathname === '/fiche' ? (
        <FicheScreen number={number} onNavigate={navigate} />
      ) : pathname === '/remise' ? (
        <RemiseScreen number={number} session={session} onNavigate={navigate} />
      ) : (
        <SearchScreen onNavigate={navigate} />
      )}
    </div>
  );
};

export default App;
