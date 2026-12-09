import React, { useState, useEffect } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Dossier, StatusType } from '../types.js';
import { validateDossierForm, DossierFormValues } from '../utils/validation.js';
import { formatDateToScreen } from '../utils/date.js';

export function FicheScreen() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number');

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [formValues, setFormValues] = useState<DossierFormValues>({ applicant: '', subject: '' });
  const [errors, setErrors] = useState<string[]>([]);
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
    fetchDossier(number);
  }, [number]);

  const fetchDossier = async (num: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/dossiers/${num}`);
      if (res.ok) {
        const data: Dossier = await res.json();
        setDossier(data);
        setFormValues({ applicant: data.applicant, subject: data.subject });
      } else if (res.status === 404) {
        setErrors(['Dossier introuvable']);
      }
    } catch (e) {
      console.error('Failed to fetch dossier', e);
    } finally {
      setLoading(false);
    }
  };

  // Keyboard shortcut Ctrl+S
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (dossier && isEditable(dossier.status)) {
          submitForm();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dossier, formValues]);

  const isApplicantLocked = (status: StatusType) => status === 'EN_INSTRUCTION' || status === 'REMIS';
  const isSubjectLocked = (status: StatusType) => status === 'REMIS';
  const isEditable = (status: StatusType) => !isApplicantLocked(status) || !isSubjectLocked(status);
  const isSubmissionLinked = (status: StatusType) => status === 'EN_INSTRUCTION' || status === 'REMIS';

  const submitForm = async () => {
    if (!dossier) return;
    const errs = validateDossierForm(formValues);
    setErrors(errs);
    if (errs.length > 0) return;

    try {
      const res = await fetch(`/api/dossiers/${dossier.number}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formValues)
      });
      if (res.ok) {
        const updated = await res.json();
        setDossier(updated);
        setErrors([]);
        // Reload dossier to ensure pristine state
        fetchDossier(dossier.number);
      } else if (res.status === 409) {
        const data = await res.json();
        setErrors([data.error || 'Conflit de modification']);
      } else if (res.status === 404) {
        setErrors(['Dossier introuvable']);
      } else {
        const data = await res.json().catch(() => ({}));
        setErrors([data.error || 'Erreur lors de l\'enregistrement']);
      }
    } catch (e: any) {
      setErrors([e.message || 'Erreur réseau']);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitForm();
  };

  if (loading) {
    return <p>Chargement...</p>;
  }

  if (!dossier && errors.length > 0) {
    return <p style={{ color: 'red' }}>{errors[0]}</p>;
  }

  if (!dossier) return null;

  const editable = isEditable(dossier.status);
  const appLocked = isApplicantLocked(dossier.status);
  const subLocked = isSubjectLocked(dossier.status);
  const subLinked = isSubmissionLinked(dossier.status);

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
                      <ul style={{ color: 'red' }}>
                        {errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                    <form onSubmit={handleSubmit} id="dossierForm">
                      <input type="hidden" name="number" value={dossier.number} />
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td>Numéro</td>
                            <td>{dossier.number}</td>
                          </tr>
                          <tr>
                            <td>Statut</td>
                            <td>{statusLabels[dossier.status] || dossier.status}</td>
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
                                name="applicant"
                                size={50}
                                tabIndex={2}
                                readOnly={appLocked}
                                value={formValues.applicant}
                                onChange={e => setFormValues({ ...formValues, applicant: e.target.value })}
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
                                autoFocus
                                readOnly={subLocked}
                                value={formValues.subject}
                                onChange={e => setFormValues({ ...formValues, subject: e.target.value })}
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
                    {subLinked && (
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
