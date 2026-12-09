import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dossier, UserInfo } from '../types';
import { getDossier, submitDossier, fetchCurrentUser } from '../api';
import { formatJJMMAAAA } from '../utils/date';

export const RemisePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [error, setError] = useState<string>('');
  const [successMessage, setSuccessMessage] = useState<string>('');

  const loadData = async () => {
    if (!number) return;
    try {
      const [dData, uData] = await Promise.all([
        getDossier(number),
        fetchCurrentUser(),
      ]);
      setDossier(dData);
      setUser(uData);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement');
    }
  };

  useEffect(() => {
    loadData();
  }, [number]);

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    try {
      const updated = await submitDossier(dossier.number);
      setDossier(updated);
      setSuccessMessage('Dossier remis avec succès.');
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la remise');
    }
  };

  const getStatusLabel = (statusVal: string) => {
    switch (statusVal) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return statusVal;
    }
  };

  if (error && !dossier) {
    return (
      <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
        <tbody>
          <tr>
            <td bgColor="#336699">
              <font color="#ffffff">
                <h1>Remise du dossier</h1>
              </font>
            </td>
          </tr>
          <tr>
            <td>
              <ul>
                <li>{error}</li>
              </ul>
            </td>
          </tr>
        </tbody>
      </table>
    );
  }

  if (!dossier || !user) {
    return <div>Chargement...</div>;
  }

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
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
                    {error && <p style={{ color: 'red' }}>{error}</p>}
                    {successMessage && <p style={{ color: 'green' }}>{successMessage}</p>}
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
                          <td>{formatJJMMAAAA(dossier.filedOn)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>
                    {dossier.status === 'EN_INSTRUCTION' && (
                      user.role === 'instructeur' ? (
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
                        <p>Dossier remis le {formatJJMMAAAA(dossier.submittedOn)}</p>
                        <p>
                          <a href={`/api/dossiers/${encodeURIComponent(dossier.number)}/archive`} target="_blank" rel="noopener noreferrer">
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
