import React from 'react';
import { useState, useEffect } from 'react';

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';

function Index() {
  const [dossiers, setDossiers] = useState([]);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    fetch(`${LEGACY_API_URL}/api/dossiers`)
      .then(r => r.json())
      .then(data => setDossiers(data))
      .catch(err => console.error('Erreur chargement dossiers:', err));
  }, []);

  const filtered = dossiers.filter(d => d.numero.includes(filter));

  return (
    <div className="page-container">
      <header className="app-header">
        <h1>Gestion des Dossiers</h1>
      </header>
      
      <section className="search-section">
        <label htmlFor="search-input">Recherche:</label>
        <input
          type="text"
          id="search-input"
          placeholder="Rechercher par numéro de dossier..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </section>

      <table className="dossier-table">
        <thead>
          <tr>
            <th>N°</th>
            <th>Titre</th>
            <th>Date de création</th>
            <th>Responsable</th>
            <th>Statut</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((dossier) => (
            <tr key={dossier.numero}>
              <td>{dossier.numero}</td>
              <td>{dossier.titre}</td>
              <td>{dossier.dateCreation || '-'}</td>
              <td>{dossier.responsable || '-'}</td>
              <td>
                {dossier.status === 'REMIS' ? 'REMIS' : (dossier.status || 'A EN COURS')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="nav-footer">
        <button onClick={() => window.location.href = '/dossiers/recherche'}>Rechercher</button>
        <button onClick={() => window.location.href = '/dossiers/fiche'}>Fiche Dossier</button>
        <button onClick={() => window.location.href = '/dossiers/remise'}>Remise du Dossier</button>
      </footer>
    </div>
  );
}

export default Index;
