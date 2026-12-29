import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dossier } from '../../shared/types';
import { getDossier, submitDossier, getCurrentUser } from '../api';

export function Remise() {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [userRole, setUserRole] = useState<'agent' | 'instructeur' | ''>('');
  const [archiveUrl, setArchiveUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  const loadData = () => {
    Promise.all([
      getDossier(number),
      getCurrentUser(),
      fetch(`/api/config`).then(r => r.json()).catch(() => ({ archiveUrl: 'http://localhost:8090' }))
    ])
      .then(([d, user, config]) => {
        setDossier(d);
        setUserRole(user.role);
        // Construct archive link
        const baseArchive = config.archiveUrl || 'http://localhost:8090';
        setArchiveUrl(config.archiveHref || `${baseArchive}/accuse-de-remise?jeton=${config.archiveToken || ''}&numero=${encodeURIComponent(d.number)}`);
        setLoading(false);
      })
      .catch(err => {
        setLoadError(err.message || 'Erreur lors du chargement');
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!number) {
      setLoadError('Numéro de dossier manquant');
      setLoading(false);
      return;
    }
    loadData();
  }, [number]);

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    try {
      setActionError('');
      const updated = await submitDossier(number);
      setDossier(updated);
      // Reload config to get updated archive URL if needed
      loadData();
    } catch (err: any) {
      setActionError(err.message || 'Erreur lors de la remise du dossier');
    }
  };

  if (loading) return <div>Chargement...</div>;
  if (loadError) return <div>Erreur : {loadError}</div>;
  if (!dossier) return <div>Dossier introuvable</div>;

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgcolor="#336699">
            <font color="#ffffff">
              <h1>Remise du dossier</h1>
            </font>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {actionError && <p role="alert" style={{ color: 'red' }}>{actionError}</p>}
                    <table border={0} cellPadding={2} cellSpacing={0}>
                      <tbody>
                        <tr>
                          <td>Numéro</td>
                          <td>{dossier.number}</td>
                        </tr>
                        <tr>
                          <td>Demandeur</td>
                          <td>{dossier.applicant}</td>
                        </tr>
                        <tr>
                          <td>Objet</td>
                          <td>{dossier.subject}</td>
                        </tr>
                        <tr>
                          <td>Statut</td>
                          <td>{dossier.statusLabel}</td>
                        </tr>
                        <tr>
                          <td>Déposé le</td>
                          <td>{dossier.filedOn}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>
                    {dossier.status === 'EN_INSTRUCTION' && (
                      <>
                        {userRole === 'instructeur' ? (
                          <form onSubmit={handleRemettre}>
                            <input type="hidden" name="number" value={dossier.number} />
                            <input type="submit" value="Remettre" />
                          </form>
                        ) : (
                          <p>Remise réservée aux instructeurs</p>
                        )}
                      </>
                    )}
                    {dossier.status === 'REMIS' && (
                      <>
                        <p>Dossier remis le {dossier.submittedOn}</p>
                        <p>
                          <a href={archiveUrl}>Accusé de remise</a>
                        </p>
                      </>
                    )}
                    {dossier.status === 'BROUILLON' && (
                      <p>Ce dossier ne peut pas être remis</p>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}
