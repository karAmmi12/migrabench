import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Dossier } from '../types';
import { getDossier, updateDossier } from '../api';
import { formatJJMMAAAA } from '../utils/date';

export const DossierPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [successMessage, setSuccessMessage] = useState('');

  const subjectInputRef = useRef<HTMLInputElement>(null);

  const loadDossierData = async () => {
    if (!number) return;
    try {
      const data = await getDossier(number);
      setDossier(data);
      setApplicant(data.applicant);
      setSubject(data.subject);
    } catch (err: any) {
      setErrors([err.message || 'Dossier inconnu']);
    }
  };

  useEffect(() => {
    loadDossierData();
  }, [number]);

  useEffect(() => {
    if (subjectInputRef.current) {
      subjectInputRef.current.focus();
    }
  }, [dossier]);

  // Ctrl+S shortcut
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (dossier && isEditable(dossier)) {
          submitForm();
        }
        return false;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dossier, applicant, subject]);

  const isApplicantLocked = (d: Dossier) => {
    return d.status === 'EN_INSTRUCTION' || d.status === 'REMIS';
  };

  const isSubjectLocked = (d: Dossier) => {
    return d.status === 'REMIS';
  };

  const isEditable = (d: Dossier) => {
    return !isApplicantLocked(d) || !isSubjectLocked(d);
  };

  const submitForm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!dossier) return;

    const errs: string[] = [];

    // Demandeur validation
    if (!applicant || applicant.trim() === '') {
      errs.push('Le demandeur est obligatoire.');
    } else if (applicant.length > 80) {
      errs.push('Le demandeur doit faire 80 caractères au plus.');
    }

    // Objet validation
    if (!subject || subject.trim() === '') {
      errs.push("L'objet est obligatoire.");
    } else if (subject.length > 200) {
      errs.push("L'objet doit faire 200 caractères au plus.");
    }

    if (errs.length > 0) {
      setErrors(errs);
      setSuccessMessage('');
      return;
    }

    setErrors([]);

    updateDossier(dossier.number, applicant, subject)
      .then((updated) => {
        setDossier(updated);
        setSuccessMessage('Dossier enregistré avec succès.');
        setTimeout(() => setSuccessMessage(''), 3000);
      })
      .catch((err) => {
        setErrors([err.message || "Erreur lors de l'enregistrement"]);
      });
  };

  const getStatusLabel = (statusVal: string) => {
    switch (statusVal) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return statusVal;
    }
  };

  const isSubmissionLinked = (d: Dossier) => {
    return d.status === 'EN_INSTRUCTION' || d.status === 'REMIS';
  };

  if (!dossier && errors.length > 0) {
    return (
      <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
        <tbody>
          <tr>
            <td bgColor="#336699">
              <font color="#ffffff">
                <h1>Fiche dossier</h1>
              </font>
            </td>
          </tr>
          <tr>
            <td>
              <ul>
                {errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </td>
          </tr>
        </tbody>
      </table>
    );
  }

  if (!dossier) {
    return <div>Chargement...</div>;
  }

  const editable = isEditable(dossier);
  const applicantLocked = isApplicantLocked(dossier);
  const subjectLocked = isSubjectLocked(dossier);

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
            <font color="#ffffff">
              <h1>Fiche dossier</h1>
            </font>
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
                        {errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    )}
                    {successMessage && <p style={{ color: 'green' }}>{successMessage}</p>}
                    <form onSubmit={submitForm}>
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
                            <td>{formatJJMMAAAA(dossier.filedOn)}</td>
                          </tr>
                          <tr>
                            <td><label htmlFor="applicant">Demandeur</label></td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                name="applicant"
                                size={50}
                                tabIndex={2}
                                value={applicant}
                                readOnly={applicantLocked}
                                onChange={(e) => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="subject">Objet</label></td>
                            <td>
                              <input
                                type="text"
                                id="subject"
                                name="subject"
                                size={80}
                                tabIndex={1}
                                value={subject}
                                ref={subjectInputRef}
                                readOnly={subjectLocked}
                                onChange={(e) => setSubject(e.target.value)}
                              />
                            </td>
                          </tr>
                          {editable && (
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
                    {isSubmissionLinked(dossier) && (
                      <p>
                        <Link to={`/remise?number=${encodeURIComponent(dossier.number)}`}>
                          Remise
                        </Link>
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
