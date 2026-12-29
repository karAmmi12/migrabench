import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { SearchResultRow } from '../../shared/types';
import { searchDossiers } from '../api';
import { validateSearch } from '../validation';

export function Recherche() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [number, setNumber] = useState(searchParams.get('number') || '');
  const [applicant, setApplicant] = useState(searchParams.get('applicant') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [filedFrom, setFiledFrom] = useState(searchParams.get('filedFrom') || '');
  const [filedTo, setFiledTo] = useState(searchParams.get('filedTo') || '');

  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<SearchResultRow[] | null>(null);

  const numberInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    numberInputRef.current?.focus();
    // If URL has search params on load, execute search automatically
    const hasParams = ['number', 'applicant', 'status', 'filedFrom', 'filedTo'].some(k => searchParams.has(k));
    if (hasParams) {
      const criteria = {
        number: searchParams.get('number') || undefined,
        applicant: searchParams.get('applicant') || undefined,
        status: searchParams.get('status') || undefined,
        filedFrom: searchParams.get('filedFrom') || undefined,
        filedTo: searchParams.get('filedTo') || undefined,
      };
      const validationErrors = validateSearch(criteria);
      if (validationErrors.length > 0) {
        setErrors(validationErrors);
      } else {
        searchDossiers(criteria).then(setResults).catch(() => setResults([]));
      }
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const criteria = {
      number: number.trim() || undefined,
      applicant: applicant.trim() || undefined,
      status: status || undefined,
      filedFrom: filedFrom.trim() || undefined,
      filedTo: filedTo.trim() || undefined,
    };

    const validationErrors = validateSearch(criteria);
    setErrors(validationErrors);

    if (validationErrors.length > 0) {
      setResults(null);
      return;
    }

    const newParams: Record<string, string> = {};
    if (criteria.number) newParams.number = criteria.number;
    if (criteria.applicant) newParams.applicant = criteria.applicant;
    if (criteria.status) newParams.status = criteria.status;
    if (criteria.filedFrom) newParams.filedFrom = criteria.filedFrom;
    if (criteria.filedTo) newParams.filedTo = criteria.filedTo;
    setSearchParams(newParams);

    try {
      const res = await searchDossiers(criteria);
      setResults(res);
    } catch {
      setResults([]);
    }
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgcolor="#336699">
            <font color="#ffffff">
              <h1>Recherche de dossiers</h1>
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
                    <form onSubmit={handleSubmit}>
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td>
                              <label htmlFor="number">Numéro</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="number"
                                ref={numberInputRef}
                                size={10}
                                value={number}
                                onChange={e => setNumber(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="applicant">Demandeur</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="applicant"
                                size={30}
                                value={applicant}
                                onChange={e => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="status">Statut</label>
                            </td>
                            <td>
                              <select
                                id="status"
                                value={status}
                                onChange={e => setStatus(e.target.value)}
                              >
                                <option value="">Tous</option>
                                <option value="BROUILLON">Brouillon</option>
                                <option value="EN_INSTRUCTION">En instruction</option>
                                <option value="REMIS">Remis</option>
                              </select>
                            </td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="filedFrom">Déposé du</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="filedFrom"
                                size={10}
                                value={filedFrom}
                                onChange={e => setFiledFrom(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>
                              <label htmlFor="filedTo">Déposé au</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="filedTo"
                                size={10}
                                value={filedTo}
                                onChange={e => setFiledTo(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td>&nbsp;</td>
                            <td>
                              <input type="submit" value="Rechercher" />
                            </td>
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
                                  <Link to={`/fiche?number=${encodeURIComponent(row.number)}`}>
                                    {row.number}
                                  </Link>
                                </td>
                                <td>{row.applicant}</td>
                                <td>{row.subject}</td>
                                <td>{row.statusLabel}</td>
                                <td>{row.filedOn}</td>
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
