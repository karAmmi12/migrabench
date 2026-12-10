import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Recherche } from './components/Recherche';
import { Fiche } from './components/Fiche';
import { Remise } from './components/Remise';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Recherche />} />
        <Route path="/recherche" element={<Recherche />} />
        <Route path="/fiche" element={<Fiche />} />
        <Route path="/remise" element={<Remise />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
