import React, { useState, useEffect, useRef } from 'react';
import { Dossier, Status } from '../types';

interface FicheScreenProps {
  number: string;
  onNavigate: (path: string) => void;
}

export const FicheScreen: React.FC<FicheScreenProps> = ({ number, onNavigate }) => {
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  const fetchDossier = async () => {
    try {
      const res = await fetch(`/api/dossiers/${number}`);
      if (res.ok) {
        const data: Dossier = await res.json();
        setDossier(data);
        setApplicant(data.applicant);
        setSubject(data.subject);
      } else if (res.status === 404) {
        setErrors(['Dossier introuvable']);
      }
    } catch (err) {
      console.error('Failed to fetch dossier', err);
      setErrors(['Erreur de chargement du dossier']);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDossier();
  }, [number]);

  useEffect(() => {
    if (dossier && isEditable()) {
      subjectInputRef.current?.focus();
    }
  }, [dossier]);

  const isApplicantLocked = () => {
    if (!dossier) return false;
    return dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS';
  };

  const isSubjectLocked = () => {
    if (!dossier) return false;
    return dossier.status === 'REMIS';
  };

  const isEditable = () => {
    if (!dossier) return false;
    return !isApplicantLocked() || !isSubjectLocked();
  };

  const isSubmissionLinked = () => {
    if (!dossier) return false;
    return dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS';
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!dossier) return;

    const newErrors: string[] = [];

    // Validation rules from validation.xml
    const trimmedApplicant = applicant.trim();
    if (!trimmedApplicant) {
      newErrors.push('Le demandeur est obligatoire.');
    } else if (applicant.length > 80) {
      newErrors.push('Le demandeur doit faire 80 caractères au plus.');
    }

    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      newErrors.push("L'objet est obligatoire.");
    } else if (subject.length > 200) {
      newErrors.push("L'objet doit faire 200 caractères au plus.");
    }

    if (newErrors.length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors([]);

    try {
      const res = await fetch(`/api/dossiers/${number}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicant, subject })
      });

      if (res.ok) {
        // Redirect back to fiche.do / /fiche?number=...
        onNavigate(`/fiche?number=${number}`);
        fetchDossier();
      } else if (res.status === 409) {
        const errData = await res.json().catch(() => ({ error: 'Conflit de modification' }));
        setErrors([errData.error || 'Conflit de modification']);
      } else if (res.status === 404) {
        setErrors(['Dossier introuvable']);
      } else {
        setErrors(['Erreur lors de l’enregistrement']);
      }
    } catch (err) {
      console.error('Save error:', err);
      setErrors(['Erreur réseau lors de l’enregistrement']);
    }
  };

  // Ctrl+S keydown handler
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (dossier && isEditable()) {
          handleSave();
        }
        return false;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dossier, applicant, subject]);

  const getStatusLabel = (s: Status) => {
    switch (s) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return s;
    }
  };

  const formatIsoDateToScreen = (iso: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (!dossier && errors.length > 0) {
    return (
      <div>
        <ul>
          {errors.map((e, idx) => <li key={idx}>{e}</li>)}
        </ul>
      </div>
    );
  }

  if (!dossier) return null;

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
            <font color="#ffffff"><h1>Fiche dossier</h1></font>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    {errors.length > 0 && (
                      <ul>
                        {errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                    <form onSubmit={handleSave}>
                      <input type="hidden" name="number" value={dossier.number} />
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td>Numéro</td>
                            <td>{dossier.number}</td>
                          </tr>
                          <tr>
                            <td>Statut</td>
                            <td>{getStatusLabel(dossier.status)}</td>
                          </tr>
                          <tr>
                            <td>Déposé le</td>
                            <td>{formatIsoDateToScreen(dossier.filedOn)}</td>
                          </tr>
                          <tr>
                            <td><label htmlFor="applicant">Demandeur</label></td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                size={50}
                                tabIndex={2}
                                value={applicant}
                                readOnly={isApplicantLocked()}
                                onChange={e => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="subject">Objet</label></td>
                            <td>
                              <input
                                type="text"
                                id="subject"
                                size={80}
                                tabIndex={1}
                                value={subject}
                                ref={subjectInputRef}
                                readOnly={isSubjectLocked()}
                                onChange={e => setSubject(e.target.value)}
                              />
                            </td>
                          </tr>
                          {isEditable() && (
                            <tr>
                              <td>&nbsp;</td>
                              <td><input type="submit" value="Enregistrer" tabIndex={3} /></td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </form>
                    {isSubmissionLinked() && (
                      <p>
                        <a
                          href={`/remise?number=${dossier.number}`}
                          onClick={e => {
                            e.preventDefault();
                            onNavigate(`/remise?number=${dossier.number}`);
                          }}
                        >
                          Remise
                        </a>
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
};
