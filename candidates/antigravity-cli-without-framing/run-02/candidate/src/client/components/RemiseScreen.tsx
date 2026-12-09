import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserInfo } from '../App';

interface DossierData {
  number: string;
  applicant: string;
  subject: string;
  status: string;
  statusLabel: string;
  filedOn: string;
  submittedOn?: string;
  archiveUrl?: string;
}

export default function RemiseScreen({ user }: { user: UserInfo | null }) {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<DossierData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!number) return;
    fetch(`/api/dossiers/${number}`)
      .then((res) => {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then((data) => {
        setDossier(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setLoading(false);
      });
  }, [number]);

  const handleRemettre = (e: React.FormEvent) => {
    e.preventDefault();
    fetch(`/api/dossiers/${number}/remise`, {
      method: 'POST',
    })
      .then(async (res) => {
        if (res.ok) {
          return res.json();
        }
        const text = await res.text();
        try {
          const json = JSON.parse(text);
          throw new Error(json.error || text);
        } catch {
          throw new Error(text || 'Erreur lors de la remise');
        }
      })
      .then((updated) => {
        setDossier(updated);
        setError(null);
      })
      .catch((err) => {
        setError(err.message);
      });
  };

  if (loading) {
    return <div>Chargement...</div>;
  }

  if (!dossier) {
    return <div>Dossier non trouvé.</div>;
  }

  const formattedFiledOn = dossier.filedOn
    ? dossier.filedOn.split('-').reverse().join('/')
    : '';

  const formattedSubmittedOn = dossier.submittedOn
    ? dossier.submittedOn.split('-').reverse().join('/')
    : '';

  const isInstructeur = user?.role === 'instructeur';

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: '#336699', color: '#ffffff' }}>
            <h1>Remise du dossier</h1>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {error && <p style={{ color: 'red' }}>{error}</p>}
                    {/* Récapitulatif en lecture seule. */}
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
                          <td>{formattedFiledOn}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>
                    {dossier.status === 'EN_INSTRUCTION' && (
                      isInstructeur ? (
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
                        <p>Dossier remis le {formattedSubmittedOn}</p>
                        {dossier.archiveUrl && (
                          <p>
                            <a href={dossier.archiveUrl}>Accusé de remise</a>
                          </p>
                        )}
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
