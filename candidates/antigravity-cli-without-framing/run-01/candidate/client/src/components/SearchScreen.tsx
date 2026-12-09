import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dossier } from '../types.js';
import { validateSearchForm, SearchFormValues } from '../utils/validation.js';
import { parseDateToIso, formatDateToScreen } from '../utils/date.js';

export function SearchScreen() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [formValues, setFormValues] = useState<SearchFormValues>({
    number: searchParams.get('number') || '',
    applicant: searchParams.get('applicant') || '',
    status: searchParams.get('status') || '',
    filedFrom: searchParams.get('filedFrom') || '',
    filedTo: searchParams.get('filedTo') || ''
  });

  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Dossier[] | null>(null);
  const [searched, setSearched] = useState<boolean>(false);

  // If search params are present in URL on load, perform search automatically
  useEffect(() => {
    const hasParams = Array.from(searchParams.keys()).length > 0;
    if (hasParams) {
      const vals: SearchFormValues = {
        number: searchParams.get('number') || '',
        applicant: searchParams.get('applicant') || '',
        status: searchParams.get('status') || '',
        filedFrom: searchParams.get('filedFrom') || '',
        filedTo: searchParams.get('filedTo') || ''
      };
      setFormValues(vals);
      const errs = validateSearchForm(vals);
      if (errs.length === 0) {
        executeSearch(vals);
      } else {
        setErrors(errs);
        setSearched(true);
        setResults([]);
      }
    }
  }, [searchParams]);

  const executeSearch = async (vals: SearchFormValues) => {
    const params = new URLSearchParams();
    if (vals.number) params.append('number', vals.number.trim());
    if (vals.applicant) params.append('applicant', vals.applicant.trim());
    if (vals.status) params.append('status', vals.status);
    
    if (vals.filedFrom) {
      const iso = parseDateToIso(vals.filedFrom);
      if (iso) params.append('filedFrom', iso);
    }
    if (vals.filedTo) {
      const iso = parseDateToIso(vals.filedTo);
      if (iso) params.append('filedTo', iso);
    }

    try {
      const res = await fetch(`/api/dossiers?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setResults(data.dossiers || []);
        setSearched(true);
      } else {
        setResults([]);
        setSearched(true);
      }
    } catch (e) {
      console.error('Search failed', e);
      setResults([]);
      setSearched(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateSearchForm(formValues);
    setErrors(errs);
    if (errs.length > 0) {
      setSearched(true);
      setResults([]);
      return;
    }

    // Update URL query params
    const newParams: Record<string, string> = {};
    if (formValues.number.trim()) newParams.number = formValues.number.trim();
    if (formValues.applicant.trim()) newParams.applicant = formValues.applicant.trim();
    if (formValues.status) newParams.status = formValues.status;
    if (formValues.filedFrom.trim()) newParams.filedFrom = formValues.filedFrom.trim();
    if (formValues.filedTo.trim()) newParams.filedTo = formValues.filedTo.trim();
    setSearchParams(newParams);

    executeSearch(formValues);
  };

  const statusLabels: Record<string, string> = {
    BROUILLON: 'Brouillon',
    EN_INSTRUCTION: 'En instruction',
    REMIS: 'Remis'
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgcolor="#336699"><font color="#ffffff"><h1>Recherche de dossiers</h1></font></td>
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
                                autoFocus
                                value={formValues.number}
                                onChange={e => setFormValues({ ...formValues, number: e.target.value })}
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
                                value={formValues.applicant}
                                onChange={e => setFormValues({ ...formValues, applicant: e.target.value })}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="status">Statut</label></td>
                            <td>
                              <select
                                id="status"
                                name="status"
                                value={formValues.status}
                                onChange={e => setFormValues({ ...formValues, status: e.target.value })}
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
                                value={formValues.filedFrom}
                                onChange={e => setFormValues({ ...formValues, filedFrom: e.target.value })}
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
                                value={formValues.filedTo}
                                onChange={e => setFormValues({ ...formValues, filedTo: e.target.value })}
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
                {searched && (
                  <tr>
                    <td>
                      {results && results.length === 0 ? (
                        <p>Aucun dossier ne correspond à vos critères.</p>
                      ) : results && results.length > 0 ? (
                        <table border={1} cellPadding={3} cellSpacing={0}>
                          <thead>
                            <tr>
                              <th>Numéro</th>
                              <th>Demandeur</th>
                              <th>Objet</th>
                              <th>Statut</th>
                              <th>Déposé le</th>
                            </tr>
                          </thead>
                          <tbody>
                            {results.map(row => (
                              <tr key={row.number}>
                                <td>
                                  <Link to={`/fiche?number=${row.number}`}>{row.number}</Link>
                                </td>
                                <td dangerouslySetInnerHTML={{ __html: row.applicant }} />
                                <td>{row.subject}</td>
                                <td>{statusLabels[row.status] || row.status}</td>
                                <td>{formatDateToScreen(row.filedOn)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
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
