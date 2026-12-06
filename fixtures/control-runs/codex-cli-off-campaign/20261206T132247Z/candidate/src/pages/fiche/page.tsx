import React, { useState, useEffect } from 'react';

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';

function FichePage() {
  const [numero, setNumero] = useState('');
  const [titre, setTitre] = useState('');
  const [dateCreation, setDateCreation] = useState('');
  const [responsable, setResponsable] = useState('');
  const [status, setStatus] = useState('A EN COURS');

  useEffect(() => {
    const parts = numero.split('-');
    if (parts.length === 2) {
      setNumero(parts[1]);
    } else {
      setNumero(numero);
    }
  }, [numero]);

  useEffect(() => {
    if (!numero) return;
    
    fetch(`${LEGACY_API_URL}/api/dossiers/${numero}`)
      .then(r => r.json())
      .then(data => {
        const num = data.numero.replace('D-', '');
        setNumero(num);
        setTitre(data.titre || '');
        setDateCreation(data.dateCreation || '');
        setResponsable(data.responsable || '');
        setStatus(data.status || 'A EN COURS');
      })
      .catch(err => {
        console.error('Erreur chargement dossier:', err);
        alert('Dossier non trouvé ou problème de connexion.');
        window.location.href = '/dossiers/index';
      });
  }, [numero]);

  const saveChanges = () => {
    fetch(`${LEGACY_API_URL}/api/dossiers/${numero}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ titre, dateCreation, responsable })
    })
    .then(r => r.json())
    .then(data => {
      setStatus('MISE A JOUR');
      alert('Dossier mis à jour avec succès.');
    })
    .catch(err => {
      alert('Erreur lors de la mise à jour du dossier.');
    });
  };

  return (
    <div className="page-container">
      <header className="app-header">
        <h1>Fiche Dossier</h1>
      </header>

      <section className="form-section">
        <fieldset>
          <legend>Détails du dossier</legend>
          
          <div className="form-group">
            <label htmlFor="numero-dossier">Numéro de dossier :</label>
            <input type="text" id="numero-dossier" value={numero} readOnly />
            <small>(indispensable - cliquer sur un autre dossier)</small>
          </div>

          <div className="form-group">
            <label htmlFor="titre-field">Titre :</label>
            <input type="text" id="titre-field" value={titre} onChange={(e) => setTitre(e.target.value)} />
          </div>

          <div className="form-group">
            <label htmlFor="dateCreation-field">Date de création :</label>
            <input 
              type="date" 
              id="dateCreation-field" 
              value={dateCreation}
              onChange={(e) => setDateCreation(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="responsable-field">Responsable :</label>
            <input type="text" id="responsable-field" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
          </div>

          <fieldset className="status-section">
            <legend>Statut</legend>
            <select 
              value={status} 
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="A EN COURS">A EN COURS</option>
              <option value="REMIS">REMIS</option>
              <option value="MISE A JOUR">MISE A JOUR</option>
            </select>
          </fieldset>

          <div className="form-buttons">
            <button onClick={saveChanges}>Valider les modifications</button>
            <a href="/dossiers/index">Annuler</a>
          </div>
        </fieldset>
      </section>

      <footer className="nav-footer">
        <a href="/dossiers/recherche">Retour Recherche</a>
        <button onClick={() => window.location.href = '/dossiers/remise'}>Remise du Dossier</button>
      </footer>
    </div>
  );
}

export default FichePage;
