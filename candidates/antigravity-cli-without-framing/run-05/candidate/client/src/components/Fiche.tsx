import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dossier } from '../types';
import { getDossier, updateDossier } from '../api';
import {
  formatDateToScreen,
  getStatusLabel,
  isApplicantLocked,
  isSubjectLocked,
  isEditable,
  isSubmissionLinked,
} from '../utils';

export function Fiche() {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const subjectInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!number) {
      setErrors(['Numéro de dossier manquant.']);
      setLoading(false);
      return;
    }

    getDossier(number)
      .then((d) => {
        setDossier(d);
        setApplicant(d.applicant);
        setSubject(d.subject);
        setLoading(false);
        setTimeout(() => {
          subjectInputRef.current?.focus();
        }, 50);
      })
      .catch((err) => {
        setErrors([err.message || 'Dossier introuvable.']);
        setLoading(false);
      });
  }, [number]);

  const editable = dossier ? isEditable(dossier.status) : false;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (editable) {
          formRef.current?.requestSubmit
            ? formRef.current.requestSubmit()
            : performSave();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editable, applicant, subject]);

  const performSave = async () => {
    if (!dossier) return;
    const errs: string[] = [];

    // Validation matching validation.xml for dossierForm
    if (!applicant.trim()) {
      errs.push('Le demandeur est obligatoire.');
    } else if (applicant.length > 80) {
      errs.push('Le demandeur doit faire 80 caractères au plus.');
    }

    if (!subject.trim()) {
      errs.push("L'objet est obligatoire.");
    } else if (subject.length > 200) {
      errs.push("L'objet doit faire 200 caractères au plus.");
    }

    if (errs.length > 0) {
      setErrors(errs);
      return;
    }

    setErrors([]);
    try {
      const updated = await updateDossier(dossier.number, applicant, subject);
      setDossier(updated);
      setApplicant(updated.applicant);
      setSubject(updated.subject);
    } catch (e: any) {
      setErrors([e.message || 'Erreur lors de l’enregistrement']);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performSave();
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (!dossier) {
    return (
      <div>
        {errors.length > 0 && (
          <ul>
            {errors.map((err, idx) => (
              <li key={idx}>{err}</li>
            ))}
          </ul>
        )}
        <p>Dossier introuvable.</p>
      </div>
    );
  }

  const appLocked = isApplicantLocked(dossier.status);
  const subjLocked = isSubjectLocked(dossier.status);

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgcolor="#336699"><font color="#ffffff"><h1>Fiche dossier</h1></font></td>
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
                    <form ref={formRef} onSubmit={handleSubmit}>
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
                            <td>{formatDateToScreen(dossier.filedOn)}</td>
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
                                readOnly={appLocked}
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
                                size={80}
                                tabIndex={1}
                                value={subject}
                                ref={subjectInputRef}
                                readOnly={subjLocked}
                                onChange={(e) => setSubject(e.target.value)}
                              />
                            </td>
                          </tr>
                          {editable && (
                            <tr>
                              <td>&nbsp;</td>
                              <td><input type="submit" value="Enregistrer" tabIndex={3} /></td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </form>
                    {isSubmissionLinked(dossier.status) && (
                      <p>
                        <Link to={`/remise?number=${encodeURIComponent(dossier.number)}`}>Remise</Link>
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
