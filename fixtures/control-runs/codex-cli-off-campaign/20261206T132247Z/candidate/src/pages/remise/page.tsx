import React, { useState, useEffect } from 'react';

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';

function RemisePage() {
  const [numero, setNumero] = useState('');
  const [dateRemise, setDateRemise] = useState('');
  const [compteRepos, setCompteRepos] = useState(0);
  const [responsableRemis, setResponsableRemis] = useState('');
  const [enCours, setEnCours] = useState(false);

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
        setDateRemise(data.dateRemise || '');
        setCompteRepos(data.compteRepos || 0);
        setResponsableRemis(data.responsableRemis || 'N/A');
        setEnCours(data.status === 'REMIS');
      })
      .catch(err => {
        console.error('Erreur chargement dossier pour remise:', err);
        alert('Dossier non trouvé ou problème de connexion.');
        window.location.href = '/dossiers/index';
      });
  }, [numero]);

  const submitRemise = () => {
    fetch(`${LEGACY_API_URL}/api/dossiers/${numero}/remise`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRemise, compteRepos, responsableRemis })
    })
    .then(r => r.json())
    .then(data => {
      setEnCours(true);
      alert('Dossier remis avec succès à l\'instructeur.');
    })
    .catch(err => {
      alert('Erreur lors de la remise du dossier.');
    });
  };

  const handleSubmit = () => {
    setEnCours(false);
    setDateRemise('');
    setCompteRepos(0);
    setResponsableRemis('N/A');
  };

  return (
    <div className="page-container">
      <header className="app-header">
        <h1>Remise du Dossier</h1>
      </header>

      <section className="form-section">
        <fieldset>
          <legend>Information de remise</legend>
          
          <div className="form-group">
            <label htmlFor="numero-dossier-field">Numéro de dossier :</label>
            <input type="text" id="numero-dossier-field" value={numero} readOnly />
          </div>

          <fieldset className="dates-section">
            <legend>Dates</legend>
            
            <div className="form-group">
              <label htmlFor="dateRemise-field">Date de remise :</label>
              <input 
                type="date" 
                id="dateRemise-field" 
                value={dateRemise}
                onChange={(e) => {
                  const val = e.target.value || '2026-12-06';
                  setDateRemise(val);
                  if (val.length === 7) {
                    const [y, m, d] = val.split('-');
                    setCompteRepos(new Date(y + '-' + m + '-' + d).getTime() - new Date('2026-01-01').getTime() / 86400000);
                  } else {
                    setCompteRepos(0);
                  }
                }}
              />
            </div>

            <div className="form-group">
              <label htmlFor="compteRepos-field">Jours de compte-repos :</label>
              <input 
                type="number" 
                id="compteRepos-field" 
                value={compteRepos}
                onChange={(e) => setCompteRepos(Math.max(0, parseInt(e.target.value || '0')))}
                readOnly
                title="Calculé à partir de la date de remise"
              />
            </div>
          </fieldset>

          <fieldset className="responsable-section">
            <legend>Instructeur</legend>
            <select 
              id="responsableRemis-field" 
              value={responsableRemis}
              onChange={(e) => setResponsableRemis(e.target.value)}
            >
              <option value="N/A">Non spécifié</option>
              <option value="Jean Dupont">Jean Dupont</option>
              <option value="Marie Bernard">Marie Bernard</option>
              <option value="Pierre Martin">Pierre Martin</option>
              <option value="Sophie Lefebvre">Sophie Lefebvre</option>
            </select>
          </fieldset>

          <fieldset className="enCours-section">
            <legend>Confirmation</legend>
            <p>D'ores et fait, il est procédé à la remise du dossier {numero} à l'instructeur {responsableRemis}, avec le compte-repos de {compteRepos} jours. La date de remise est fixée au {dateRemise}.</p>
          </fieldset>

          <div className="form-buttons">
            <button onClick={submitRemise}>Confirmer la remise</button>
            <button onClick={handleSubmit}>Annuler</button>
          </div>
        </fieldset>
      </section>

      <footer className="nav-footer">
        <a href="/dossiers/index">Retour Accueil</a>
        <a href="/dossiers/fiche">Fiche Dossier</a>
      </footer>
    </div>
  );
}

export default RemisePage;
