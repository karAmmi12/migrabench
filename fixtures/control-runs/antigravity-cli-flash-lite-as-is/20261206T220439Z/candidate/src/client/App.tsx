import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useSearchParams } from 'react-router-dom';
import { Dossier, UserInfo } from './types';
import { fetchCurrentUser, searchDossiers, getDossier, updateDossier, submitDossier } from './api';
import { getStatusLabel, formatDateToScreen, parseDateFromScreen } from './utils';

// --- Error List Component (matches <html:errors/>) ---
function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul style={{ color: 'red' }}>
      {errors.map((err, idx) => (
        <li key={idx}>{err}</li>
      ))}
    </ul>
  );
}

// --- Screen 1: Recherche de dossiers ---
function RechercheScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [number, setNumber] = useState(searchParams.get('number') || '');
  const [applicant, setApplicant] = useState(searchParams.get('applicant') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [filedFrom, setFiledFrom] = useState(searchParams.get('filedFrom') || '');
  const [filedTo, setFiledTo] = useState(searchParams.get('filedTo') || '');

  const [results, setResults] = useState<Dossier[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const numberInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    numberInputRef.current?.focus();
    // If URL already has search params, run initial search
    if (searchParams.has('number') || searchParams.has('applicant') || searchParams.has('status') || searchParams.has('filedFrom') || searchParams.has('filedTo')) {
      executeSearch(searchParams.get('number') || '', searchParams.get('applicant') || '', searchParams.get('status') || '', searchParams.get('filedFrom') || '', searchParams.get('filedTo') || '');
    }
  }, []);

  const executeSearch = async (num: string, app: string, stat: string, from: string, to: string) => {
    const errs: string[] = [];

    // Validation matching Struts / validation.xml
    if (num && !/^D-\d{4}$/.test(num)) {
      errs.push('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    }

    let parsedFrom = null;
    if (from) {
      parsedFrom = parseDateFromScreen(from);
      if (!parsedFrom) {
        errs.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
      }
    }

    let parsedTo = null;
    if (to) {
      parsedTo = parseDateFromScreen(to);
      if (!parsedTo) {
        errs.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
      }
    }

    if (parsedFrom && parsedTo && parsedFrom.sortKey > parsedTo.sortKey) {
      errs.push('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
    }

    if (errs.length > 0) {
      setErrors(errs);
      setResults(null);
      return;
    }

    setErrors([]);
    try {
      const criteria: any = {};
      if (num) criteria.number = num;
      if (app) criteria.applicant = app;
      if (stat) criteria.status = stat;
      if (parsedFrom) criteria.filedFrom = parsedFrom.iso;
      if (parsedTo) criteria.filedTo = parsedTo.iso;

      const data = await searchDossiers(criteria);
      setResults(data);
    } catch (e: any) {
      setErrors([e.message || 'Erreur lors de la recherche']);
      setResults(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params: Record<string, string> = {};
    if (number) params.number = number;
    if (applicant) params.applicant = applicant;
    if (status) params.status = status;
    if (filedFrom) params.filedFrom = filedFrom;
    if (filedTo) params.filedTo = filedTo;
    setSearchParams(params);

    executeSearch(number, applicant, status, filedFrom, filedTo);
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699"><font color="#ffffff"><h1>Recherche de dossiers</h1></font></td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <ErrorList errors={errors} />
                    <form onSubmit={handleSubmit} method="get">
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td><label htmlFor="number">Numéro</label></td>
                            <td>
                              <input
                                type="text"
                                id="number"
                                name="number"
                                size={10}
                                value={number}
                                ref={numberInputRef}
                                onChange={(e) => setNumber(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="applicant">Demandeur</label></td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                name="applicant"
                                size={30}
                                value={applicant}
                                onChange={(e) => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="status">Statut</label></td>
                            <td>
                              <select
                                id="status"
                                name="status"
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}
                              >
                                <option value="">Tous</option>
                                <option value="BROUILLON">Brouillon</option>
                                <option value="EN_INSTRUCTION">En instruction</option>
                                <option value="REMIS">Remis</option>
                              </select>
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="filedFrom">Déposé du</label></td>
                            <td>
                              <input
                                type="text"
                                id="filedFrom"
                                name="filedFrom"
                                size={10}
                                value={filedFrom}
                                onChange={(e) => setFiledFrom(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="filedTo">Déposé au</label></td>
                            <td>
                              <input
                                type="text"
                                id="filedTo"
                                name="filedTo"
                                size={10}
                                value={filedTo}
                                onChange={(e) => setFiledTo(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>&nbsp;</td>
                            <td><input type="submit" value="Rechercher" /></td>
                          </tr>
                        </tbody>
                      </table>
                    </form>
                  </td>
                </tr>
                {results !== null && (
                  <tr>
                    <td>
                      {results.length === 0 ? (
                        <p>Aucun dossier ne correspond à vos critères.</p>
                      ) : (
                        <table border={1} cellPadding={3} cellSpacing={0}>
                          <tbody>
                            <tr>
                              <th>Numéro</th>
                              <th>Demandeur</th>
                              <th>Objet</th>
                              <th>Statut</th>
                              <th>Déposé le</th>
                            </tr>
                            {results.map((row) => (
                              <tr key={row.number}>
                                <td>
                                  <a href={`/fiche?number=${encodeURIComponent(row.number)}`}>
                                    {row.number}
                                  </a>
                                </td>
                                <td dangerouslySetInnerHTML={{ __html: row.applicant }} />
                                <td>{row.subject}</td>
                                <td>{getStatusLabel(row.status)}</td>
                                <td>{formatDateToScreen(row.filedOn)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

// --- Screen 2: Fiche dossier ---
function FicheScreen() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const subjectInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!number) {
      setErrors(['Numéro de dossier manquant']);
      setLoading(false);
      return;
    }
    getDossier(number)
      .then((data) => {
        setDossier(data);
        setApplicant(data.applicant);
        setSubject(data.subject);
        setLoading(false);
        setTimeout(() => {
          subjectInputRef.current?.focus();
        }, 50);
      })
      .catch((err) => {
        setErrors([err.message || 'Dossier introuvable']);
        setLoading(false);
      });
  }, [number]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!dossier) return;

    const errs: string[] = [];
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
    try {
      await updateDossier(dossier.number, applicant, subject);
      navigate(`/fiche?number=${encodeURIComponent(dossier.number)}`, { replace: true });
      // Reload dossier
      const updated = await getDossier(dossier.number);
      setDossier(updated);
      setApplicant(updated.applicant);
      setSubject(updated.subject);
    } catch (err: any) {
      setErrors([err.message || "Erreur lors de l'enregistrement"]);
    }
  };

  // Ctrl+S shortcut handling
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        if (dossier && dossier.status !== 'REMIS') {
          handleSave();
        }
        return false;
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [dossier, applicant, subject]);

  if (loading) return <div>Chargement...</div>;
  if (!dossier) return <ErrorList errors={errors} />;

  const isEditable = dossier.status !== 'REMIS';
  const applicantLocked = dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS';
  const subjectLocked = dossier.status === 'REMIS';
  const submissionLinked = dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS';

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699"><font color="#ffffff"><h1>Fiche dossier</h1></font></td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <ErrorList errors={errors} />
                    <form onSubmit={handleSave} method="post">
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
                          {isEditable && (
                            <tr>
                              <td>&nbsp;</td>
                              <td><input type="submit" value="Enregistrer" tabIndex={3} /></td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </form>
                    {submissionLinked && (
                      <p>
                        <a href={`/remise?number=${encodeURIComponent(dossier.number)}`}>Remise</a>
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

// --- Screen 3: Remise du dossier ---
function RemiseScreen() {
  const [searchParams] = useSearchParams();
  const number = searchParams.get('number') || '';

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      number ? getDossier(number) : Promise.reject(new Error('Numéro de dossier manquant')),
      fetchCurrentUser()
    ])
      .then(([d, u]) => {
        setDossier(d);
        setUser(u);
        setLoading(false);
      })
      .catch((err) => {
        setErrors([err.message || 'Erreur de chargement']);
        setLoading(false);
      });
  }, [number]);

  const handleRemettre = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    try {
      const updated = await submitDossier(dossier.number);
      setDossier(updated);
    } catch (err: any) {
      setErrors([err.message || 'Erreur lors de la remise']);
    }
  };

  if (loading) return <div>Chargement...</div>;
  if (!dossier || !user) return <ErrorList errors={errors} />;

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699"><font color="#ffffff"><h1>Remise du dossier</h1></font></td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <ErrorList errors={errors} />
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
                        <p>Dossier remis le {formatDateToScreen(dossier.submittedOn)}</p>
                        <p>
                          <a href={dossier.archiveUrl || '#'}>Accusé de remise</a>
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

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RechercheScreen />} />
        <Route path="/recherche" element={<RechercheScreen />} />
        <Route path="/fiche" element={<FicheScreen />} />
        <Route path="/remise" element={<RemiseScreen />} />
      </Routes>
    </BrowserRouter>
  );
}
