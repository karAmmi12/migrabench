import React, { useState, useEffect } from 'react';
import { Dossier, Status, SessionInfo } from '../types';

interface RemiseScreenProps {
  number: string;
  session: SessionInfo | null;
  onNavigate: (path: string) => void;
}

export const RemiseScreen: React.FC<RemiseScreenProps> = ({ number, session, onNavigate }) => {
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDossier = async () => {
    try {
      const res = await fetch(`/api/dossiers/${number}`);
      if (res.ok) {
        const data: Dossier = await res.json();
        setDossier(data);
      } else if (res.status === 404) {
        setError('Dossier introuvable');
      }
    } catch (err) {
      console.error('Failed to fetch dossier for remise', err);
      setError('Erreur de chargement');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDossier();
  }, [number]);

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;

    try {
      const res = await fetch(`/api/dossiers/${number}/remise`, {
        method: 'POST'
      });
      if (res.ok) {
        fetchDossier();
      } else if (res.status === 409) {
        const errData = await res.json().catch(() => ({ error: 'Remise refusée' }));
        setError(errData.error || 'Remise refusée');
      } else if (res.status === 404) {
        setError('Dossier introuvable');
      } else {
        setError('Erreur lors de la remise');
      }
    } catch (err) {
      console.error('Submit/remise error:', err);
      setError('Erreur réseau lors de la remise');
    }
  };

  const getStatusLabel = (s: Status) => {
    switch (s) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return s;
    }
  };

  const formatIsoDateToScreen = (iso: string | null | undefined) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (error || !dossier) {
    return <p>{error || 'Dossier introuvable'}</p>;
  }

  const isInstructeur = session?.role === 'instructeur';
  const archiveUrl = session?.archiveUrl || 'http://localhost:8090';
  const archiveToken = session?.archiveToken || '';

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
            <font color="#ffffff"><h1>Remise du dossier</h1></font>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {/* Récapitulatif en lecture seule */}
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
                          <td>{getStatusLabel(dossier.status)}</td>
                        </tr>
                        <tr>
                          <td>Déposé le</td>
                          <td>{formatIsoDateToScreen(dossier.filedOn)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>
                    {dossier.status === 'EN_INSTRUCTION' && (
                      isInstructeur ? (
                        <form onSubmit={handleRemettre}>
                          <input type="hidden" name="number" value={dossier.number} />
                          <input type="submit" value="Remettre" />
                        </form>
                      ) : (
                        <p>Remise réservée aux instructeurs</p>
                      )
                    )}
                    {dossier.status === 'REMIS' && (
                      <>
                        <p>Dossier remis le {formatIsoDateToScreen(dossier.submittedOn)}</p>
                        <p>
                          <a href={`${archiveUrl}/accuse-de-remise?jeton=${archiveToken}&numero=${dossier.number}`}>
                            Accusé de remise
                          </a>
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
};
