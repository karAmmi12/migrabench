import React, { useState, useEffect } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { UserInfo } from '../App';

interface DossierData {
  number: string;
  applicant: string;
  subject: string;
  status: string;
  statusLabel: string;
  filedOn: string;
  submittedOn?: string;
  applicantLocked: boolean;
  subjectLocked: boolean;
  editable: boolean;
  submissionLinked: boolean;
}

export default function FicheScreen({ user }: { user: UserInfo | null }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<DossierData | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!number) return;
    fetch(`/api/dossiers/${number}`)
      .then((res) => {
        if (!res.ok) throw new Error('Not found');
        return res.json();
      })
      .then((data) => {
        setDossier(data);
        setApplicant(data.applicant || '');
        setSubject(data.subject || '');
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setLoading(false);
      });
  }, [number]);

  // Handle Ctrl+S keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (dossier && dossier.editable) {
          submitForm();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dossier, applicant, subject]);

  const submitForm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!dossier || !dossier.editable) return;

    const errs: string[] = [];

    // Validation matching validation.xml
    if (!applicant || applicant.trim() === '') {
      errs.push('Le demandeur est obligatoire.');
    } else if (applicant.length > 80) {
      errs.push('Le demandeur doit faire 80 caractères au plus.');
    }

    if (!subject || subject.trim() === '') {
      errs.push("L'objet est obligatoire.");
    } else if (subject.length > 200) {
      errs.push("L'objet doit faire 200 caractères au plus.");
    }

    if (errs.length > 0) {
      setErrors(errs);
      return;
    }

    setErrors([]);

    fetch(`/api/dossiers/${number}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ applicant, subject }),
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
          throw new Error(text || 'Erreur lors de l\'enregistrement');
        }
      })
      .then((updated) => {
        setDossier(updated);
        navigate(`/fiche?number=${number}`, { replace: true });
      })
      .catch((err) => {
        setErrors([err.message]);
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

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: '#336699', color: '#ffffff' }}>
            <h1>Fiche dossier</h1>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {errors.length > 0 && (
                      <ul style={{ color: 'red' }}>
                        {errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                    <form onSubmit={submitForm} method="post" name="dossierForm">
                      <input type="hidden" name="number" value={dossier.number} />
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td>Numéro</td>
                            <td>{dossier.number}</td>
                          </tr>
                          <tr>
                            <td>Statut</td>
                            <td>{dossier.statusLabel}</td>
                          </tr>
                          <tr>
                            <td>Déposé le</td>
                            <td>{formattedFiledOn}</td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="applicant">Demandeur</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                name="applicant"
                                size={50}
                                tabIndex={2}
                                value={applicant}
                                readOnly={dossier.applicantLocked}
                                onChange={(e) => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="subject">Objet</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="subject"
                                name="subject"
                                size={80}
                                tabIndex={1}
                                value={subject}
                                readOnly={dossier.subjectLocked}
                                onChange={(e) => setSubject(e.target.value)}
                                autoFocus
                              />
                            </td>
                          </tr>
                          {dossier.editable && (
                            <tr>
                              <td>&nbsp;</td>
                              <td>
                                <input type="submit" value="Enregistrer" tabIndex={3} />
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </form>
                    {dossier.submissionLinked && (
                      <p>
                        <Link to={`/remise?number=${dossier.number}`}>Remise</Link>
                      </p>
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
