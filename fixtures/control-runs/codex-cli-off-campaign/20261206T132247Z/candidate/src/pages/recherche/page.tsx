import React, { useState } from 'react';

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';

function RecherchePage() {
  const [numero, setNumero] = useState('');
  const [titre, setTitre] = useState('');
  const [resultats, setResultats] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');

  const searchDossiers = () => {
    let query = numero || titre;
    
    fetch(`${LEGACY_API_URL}/api/dossiers`)
      .then(r => r.json())
      .then(data => {
        const filtered = data.filter(d => {
          const matchNumber = d.numero.includes(numero);
          const matchTitre = d.titre.toLowerCase().includes(titre.toLowerCase());
          
          let statusMatch = true;
          if (statusFilter !== 'all') {
            switch (statusFilter) {
              case 'open':
                statusMatch = !d.status || d.status === 'A EN COURS';
                break;
              case 'closed':
                statusMatch = d.status === 'REMIS';
                break;
              default:
                statusMatch = true;
            }
          }
          
          return matchNumber && matchTitre && statusMatch;
        });
        
        setResultats(filtered);
      })
      .catch(err => {
        console.error('Erreur recherche:', err);
        alert('Impossible de contacter le service legacy.');
      });
  };

  const clearSearch = () => {
    setNumero('');
    setTitre('');
    setStatusFilter('all');
  };

  return (
    <div className="page-container">
      <header className="app-header">
        <h1>Recherche de Dossiers</h1>
      </header>

      <section className="search-form">
        <fieldset>
          <legend>Rechercher un dossier</legend>
          
          <div className="form-group">
            <label htmlFor="numero-field">Numéro de dossier :</label>
            <input
              type="text"
              id="numero-field"
              value={numero}
              onChange={(e) => setNumero(e.target.value.toUpperCase().replace(/\D/g, ''))}
              placeholder="Ex: D-0123"
            />
          </div>

          <div className="form-group">
            <label htmlFor="titre-field">Titre :</label>
            <input
              type="text"
              id="titre-field"
              value={titre}
              onChange={(e) => setTitre(e.target.value)}
              placeholder="Rechercher par titre..."
            />
          </div>

          <fieldset className="status-filters">
            <legend>Statut</legend>
            <label><input type="radio" name="status-filter" value="all" checked onChange={() => setStatusFilter('all')} /> Tous</label>
            <label><input type="radio" name="status-filter" value="open" onChange={() => setStatusFilter('open')} /> En cours</label>
            <label><input type="radio" name="status-filter" value="closed" checked onChange={() => setStatusFilter('closed')} /> Remis</label>
          </fieldset>

          <div className="form-buttons">
            <button onClick={searchDossiers}>Rechercher</button>
            <button onClick={clearSearch}>Effacer</button>
          </div>
        </fieldset>
      </section>

      {resultats.length > 0 && (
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
            {resultats.map(d => (
              <tr key={d.numero}>
                <td>{d.numero}</td>
                <td>{d.titre}</td>
                <td>{d.dateCreation || '-'}</td>
                <td>{d.responsable || '-'}</td>
                <td>{d.status === 'REMIS' ? 'REMIS' : 'A EN COURS'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <footer className="nav-footer">
        <a href="/dossiers/index">Retour Accueil</a>
        <button onClick={() => window.location.href = '/dossiers/fiche'}>Fiche Dossier</button>
        <button onClick={() => window.location.href = '/dossiers/remise'}>Remise du Dossier</button>
      </footer>
    </div>
  );
}

export default RecherchePage;
