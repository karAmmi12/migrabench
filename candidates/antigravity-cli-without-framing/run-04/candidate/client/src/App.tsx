import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { SearchPage } from './pages/SearchPage';
import { DossierPage } from './pages/DossierPage';
import { RemisePage } from './pages/RemisePage';
import { UserInfo } from './types';
import { fetchCurrentUser } from './api';

export const App: React.FC = () => {
  const [user, setUser] = useState<UserInfo | null>(null);

  useEffect(() => {
    fetchCurrentUser()
      .then((u) => setUser(u))
      .catch((err) => console.error('Failed to get current user:', err));
  }, []);

  return (
    <BrowserRouter>
      <div style={{ padding: '8px', fontFamily: 'sans-serif', fontSize: '14px' }}>
        <div style={{ marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f0f0f0', padding: '6px' }}>
          <div>
            <Link to="/" style={{ marginRight: '16px', fontWeight: 'bold', textDecoration: 'none', color: '#336699' }}>
              Recherche de dossiers
            </Link>
          </div>
          {user && (
            <div style={{ color: '#666' }}>
              Utilisateur : <strong>{user.username}</strong> ({user.role})
            </div>
          )}
        </div>
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/recherche" element={<SearchPage />} />
          <Route path="/fiche" element={<DossierPage />} />
          <Route path="/remise" element={<RemisePage />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
};

export default App;
