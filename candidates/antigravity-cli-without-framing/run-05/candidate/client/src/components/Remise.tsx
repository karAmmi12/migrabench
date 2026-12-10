import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dossier, UserInfo } from '../types';
import { getDossier, submitDossier, fetchUserInfo } from '../api';
import { formatDateToScreen, getStatusLabel } from '../utils';

export function Remise() {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      number ? getDossier(number) : Promise.reject(new Error('Numéro de dossier manquant.')),
      fetchUserInfo(),
    ])
      .then(([d, u]) => {
        setDossier(d);
        setUserInfo(u);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message || 'Erreur lors du chargement');
        setLoading(false);
      });
  }, [number]);

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    try {
      const updated = await submitDossier(dossier.number);
      setDossier(updated);
    } catch (e: any) {
      setError(e.message || 'Erreur lors de la remise');
    }
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (error || !dossier) {
    return <p>{error || 'Dossier introuvable.'}</p>;
  }

  const isInstructeur = userInfo?.role === 'instructeur';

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
                          <td>{formatDateToScreen(dossier.filedOn)}</td>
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
                        <p>Dossier remis le {formatDateToScreen(dossier.submittedOn)}</p>
                        <p>
                          <a
                            href={`${userInfo?.archiveUrl || 'http://localhost:8090'}/accuse-de-remise?jeton=${userInfo?.archiveToken || ''}&numero=${encodeURIComponent(dossier.number)}`}
                          >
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
