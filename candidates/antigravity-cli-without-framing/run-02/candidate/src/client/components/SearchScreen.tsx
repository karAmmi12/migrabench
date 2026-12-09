import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { UserInfo } from '../App';

interface SearchResult {
  number: string;
  applicant: string;
  subject: string;
  status: string;
  statusLabel: string;
  filedOn: string;
  submittedOn?: string;
}

// Date parsing helper
function parseDate(str: string): Date | null {
  const match = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatDateToApi(str: string): string {
  const date = parseDate(str);
  if (!date) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSortableKey(str: string): string | null {
  const date = parseDate(str);
  if (!date) return null;
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export default function SearchScreen({ user }: { user: UserInfo | null }) {
  const [searchParams, setSearchParams] = useSearchParams();

  const [number, setNumber] = useState(searchParams.get('number') || '');
  const [applicant, setApplicant] = useState(searchParams.get('applicant') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [filedFrom, setFiledFrom] = useState(searchParams.get('filedFrom') || '');
  const [filedTo, setFiledTo] = useState(searchParams.get('filedTo') || '');

  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<SearchResult[] | null>(null);

  // If query params are present in URL on load, execute search automatically
  useEffect(() => {
    const hasParams =
      searchParams.has('number') ||
      searchParams.has('applicant') ||
      searchParams.has('status') ||
      searchParams.has('filedFrom') ||
      searchParams.has('filedTo');

    if (hasParams) {
      executeSearch(
        searchParams.get('number') || '',
        searchParams.get('applicant') || '',
        searchParams.get('status') || '',
        searchParams.get('filedFrom') || '',
        searchParams.get('filedTo') || ''
      );
    }
  }, [searchParams]);

  const validateAndSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];

    // Number mask validation: ^D-[0-9]{4}$
    if (number && !/^D-[0-9]{4}$/.test(number)) {
      errs.push('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    }

    // filedFrom date validation
    let filedFromDate: Date | null = null;
    if (filedFrom) {
      filedFromDate = parseDate(filedFrom);
      if (!filedFromDate) {
        errs.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
      }
    }

    // filedTo date validation
    let filedToDate: Date | null = null;
    if (filedTo) {
      filedToDate = parseDate(filedTo);
      if (!filedToDate) {
        errs.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
      }
    }

    // filedTo validwhen comparison
    if (filedFrom && filedTo && filedFromDate && filedToDate) {
      const fromKey = getSortableKey(filedFrom);
      const toKey = getSortableKey(filedTo);
      if (fromKey && toKey && toKey < fromKey) {
        errs.push('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
      }
    }

    if (errs.length > 0) {
      setErrors(errs);
      setResults(null);
      return;
    }

    setErrors([]);
    const params: Record<string, string> = {};
    if (number) params.number = number;
    if (applicant) params.applicant = applicant;
    if (status) params.status = status;
    if (filedFrom) params.filedFrom = filedFrom;
    if (filedTo) params.filedTo = filedTo;
    setSearchParams(params);
  };

  const executeSearch = (
    num: string,
    app: string,
    stat: string,
    from: string,
    to: string
  ) => {
    const queryParams = new URLSearchParams();
    if (num) queryParams.set('number', num);
    if (app) queryParams.set('applicant', app);
    if (stat) queryParams.set('status', stat);
    if (from) queryParams.set('filedFrom', formatDateToApi(from));
    if (to) queryParams.set('filedTo', formatDateToApi(to));

    fetch(`/api/dossiers?${queryParams.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        setResults(data.dossiers || []);
      })
      .catch((err) => {
        console.error('Search error:', err);
        setResults([]);
      });
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: '#336699', color: '#ffffff' }}>
            <h1>Recherche de dossiers</h1>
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
                    <form onSubmit={validateAndSearch} method="get">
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
                                name="number"
                                size={10}
                                value={number}
                                onChange={(e) => setNumber(e.target.value)}
                                autoFocus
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
                                name="applicant"
                                size={30}
                                value={applicant}
                                onChange={(e) => setApplicant(e.target.value)}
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
                            <td>
                              <label htmlFor="filedFrom">Déposé du</label>
                            </td>
                            <td>
                              <input
                                type="text"
                                id="filedFrom"
                                name="filedFrom"
                                size={10}
                                placeholder="jj/mm/aaaa"
                                value={filedFrom}
                                onChange={(e) => setFiledFrom(e.target.value)}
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
                                name="filedTo"
                                size={10}
                                placeholder="jj/mm/aaaa"
                                value={filedTo}
                                onChange={(e) => setFiledTo(e.target.value)}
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
                            {results.map((row) => (
                              <tr key={row.number}>
                                <td>
                                  <Link to={`/fiche?number=${row.number}`}>
                                    {row.number}
                                  </Link>
                                </td>
                                <td dangerouslySetInnerHTML={{ __html: row.applicant }} />
                                <td>{row.subject}</td>
                                <td>{row.statusLabel}</td>
                                <td>
                                  {row.filedOn
                                    ? row.filedOn.split('-').reverse().join('/')
                                    : ''}
                                </td>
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
