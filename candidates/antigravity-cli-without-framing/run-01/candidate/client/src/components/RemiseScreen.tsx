import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Dossier, UserSession, ArchiveConfig, StatusType } from '../types.js';
import { formatDateToScreen } from '../utils/date.js';

export function RemiseScreen() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number');

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [session, setSession] = useState<UserSession | null>(null);
  const [archiveConfig, setArchiveConfig] = useState<ArchiveConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const statusLabels: Record<StatusType, string> = {
    BROUILLON: 'Brouillon',
    EN_INSTRUCTION: 'En instruction',
    REMIS: 'Remis'
  };

  useEffect(() => {
    if (!number) {
      navigate('/');
      return;
    }
    loadData(number);
  }, [number]);

  const loadData = async (num: string) => {
    setLoading(true);
    try {
      const [dossierRes, sessionRes, archiveRes] = await Promise.all([
        fetch(`/api/dossiers/${num}`),
        fetch('/api/session'),
        fetch('/api/archive-config')
      ]);

      if (dossierRes.ok) {
        const dData = await dossierRes.json();
        setDossier(dData);
      } else if (dossierRes.status === 404) {
        setError('Dossier introuvable');
      }

      if (sessionRes.ok) {
        const sData = await sessionRes.json();
        setSession(sData);
      }

      if (archiveRes.ok) {
        const aData = await archiveRes.json();
        setArchiveConfig(aData);
      }
    } catch (e) {
      console.error('Failed to load remise data', e);
      setError('Erreur lors du chargement');
    } finally {
      setLoading(false);
    }
  };

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;

    try {
      const res = await fetch(`/api/dossiers/${dossier.number}/remise`, {
        method: 'POST'
      });
      if (res.ok) {
        const updated = await res.json();
        setDossier(updated);
      } else if (res.status === 409) {
        const data = await res.json();
        setError(data.error || 'Remise refusée');
      } else if (res.status === 404) {
        setError('Dossier introuvable');
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'Erreur lors de la remise');
      }
    } catch (e: any) {
      setError(e.message || 'Erreur réseau');
    }
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (error && !dossier) {
    return <p style={{ color: 'red' }}>{error}</p>;
  }

  if (!dossier) return null;

  const archiveUrl = archiveConfig?.archiveUrl || 'http://localhost:8090';
  const archiveToken = archiveConfig?.archiveToken || '';

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgcolor="#336699"><font color="#ffffff"><h1>Remise du dossier</h1></font></td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {error && <p style={{ color: 'red' }}>{error}</p>}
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
                          <td>{statusLabels[dossier.status] || dossier.status}</td>
                        </tr>
                        <tr>
                          <td>Déposé le</td>
                          <td>{formatDateToScreen(dossier.filedOn)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>
                    {dossier.status === 'EN_INSTRUCTION' && (
                      session?.role === 'instructeur' ? (
                        <form onSubmit={handleRemettre} method="post">
                          <input type="hidden" name="number" value={dossier.number} />
                          <input type="submit" value="Remettre" />
                        </form>
                      ) : (
                        <p>Remise réservée aux instructeurs</p>
                      )
                    )}
                    {dossier.status === 'REMIS' && (
                      <>
                        <p>Dossier remis le {formatDateToScreen(dossier.submittedOn)}</p>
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
}
