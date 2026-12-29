import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { Dossier } from '../../shared/types';
import { getDossier, updateDossier } from '../api';
import { validateDossier } from '../validation';

export function Fiche() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const subjectInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!number) {
      setLoadError('Numéro de dossier manquant');
      setLoading(false);
      return;
    }
    getDossier(number)
      .then(d => {
        setDossier(d);
        setApplicant(d.applicant);
        setSubject(d.subject);
        setLoading(false);
        setTimeout(() => {
          subjectInputRef.current?.focus();
        }, 50);
      })
      .catch(err => {
        setLoadError(err.message || 'Dossier introuvable');
        setLoading(false);
      });
  }, [number]);

  // Ctrl+S keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (dossier && dossier.editable) {
          formRef.current?.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dossier]);

  const formRef = useRef<HTMLFormElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;

    const validationErrors = validateDossier({ applicant, subject });
    setErrors(validationErrors);
    if (validationErrors.length > 0) return;

    try {
      const updated = await updateDossier(number, applicant, subject);
      setDossier(updated);
      setErrors([]);
      navigate(`/fiche?number=${encodeURIComponent(number)}`, { replace: true });
    } catch (err: any) {
      setErrors([err.message || 'Erreur lors de l\'enregistrement']);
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
                      <ul role="alert">
                        {errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                    <form ref={formRef} onSubmit={handleSubmit} method="post">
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
                            <td>{dossier.filedOn}</td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="applicant">Demandeur</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                size={50}
                                tabIndex={2}
                                readOnly={dossier.applicantLocked}
                                value={applicant}
                                onChange={e => setApplicant(e.target.value)}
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
                                ref={subjectInputRef}
                                size={80}
                                tabIndex={1}
                                readOnly={dossier.subjectLocked}
                                value={subject}
                                onChange={e => setSubject(e.target.value)}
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
