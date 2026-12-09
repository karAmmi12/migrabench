import React, { useEffect, useState } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import SearchScreen from './components/SearchScreen';
import FicheScreen from './components/FicheScreen';
import RemiseScreen from './components/RemiseScreen';

export interface UserInfo {
  username: string;
  role: 'agent' | 'instructeur';
}

export default function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => {
        if (res.ok) return res.json();
        throw new Error('Unauthorized');
      })
      .then((data) => {
        setUser(data);
        setLoadingUser(false);
      })
      .catch((err) => {
        console.error(err);
        setLoadingUser(false);
      });
  }, []);

  if (loadingUser) {
    return <div>Chargement...</div>;
  }

  return (
    <Routes>
      <Route path="/" element={<SearchScreen user={user} />} />
      <Route path="/recherche" element={<SearchScreen user={user} />} />
      <Route path="/fiche" element={<FicheScreen user={user} />} />
      <Route path="/remise" element={<RemiseScreen user={user} />} />
    </Routes>
  );
}
