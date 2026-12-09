import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dossier, SearchCriteria } from '../types';
import { searchDossiers } from '../api';
import { isValidDateStr, parseJJMMAAAA, formatJJMMAAAA } from '../utils/date';

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [number, setNumber] = useState(searchParams.get('number') || '');
  const [applicant, setApplicant] = useState(searchParams.get('applicant') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [filedFrom, setFiledFrom] = useState(searchParams.get('filedFrom') || '');
  const [filedTo, setFiledTo] = useState(searchParams.get('filedTo') || '');

  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Dossier[] | null>(null);

  const numberInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (numberInputRef.current) {
      numberInputRef.current.focus();
    }
  }, []);

  // If URL params are present on mount, perform search automatically
  useEffect(() => {
    const hasParams =
      searchParams.has('number') ||
      searchParams.has('applicant') ||
      searchParams.has('status') ||
      searchParams.has('filedFrom') ||
      searchParams.has('filedTo');

    if (hasParams) {
      const num = searchParams.get('number') || '';
      const app = searchParams.get('applicant') || '';
      const stat = searchParams.get('status') || '';
      const fFrom = searchParams.get('filedFrom') || '';
      const fTo = searchParams.get('filedTo') || '';

      setNumber(num);
      setApplicant(app);
      setStatus(stat);
      setFiledFrom(fFrom);
      setFiledTo(fTo);

      executeSearch({
        number: num || undefined,
        applicant: app || undefined,
        status: stat || undefined,
        filedFrom: fFrom || undefined,
        filedTo: fTo || undefined,
      });
    }
  }, [searchParams]);

  const validateAndSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];

    // Validate number mask: ^D-[0-9]{4}$
    if (number && !/^D-[0-9]{4}$/.test(number)) {
      errs.push('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    }

    // Validate filedFrom date format jj/mm/aaaa
    if (filedFrom && !isValidDateStr(filedFrom)) {
      errs.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
    }

    // Validate filedTo date format jj/mm/aaaa
    if (filedTo && !isValidDateStr(filedTo)) {
      errs.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
    }

    // Validate filedTo >= filedFrom
    if (filedFrom && filedTo && isValidDateStr(filedFrom) && isValidDateStr(filedTo)) {
      const dFrom = parseJJMMAAAA(filedFrom);
      const dTo = parseJJMMAAAA(filedTo);
      if (dFrom && dTo && dTo < dFrom) {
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

    executeSearch({
      number: number || undefined,
      applicant: applicant || undefined,
      status: status || undefined,
      filedFrom: filedFrom || undefined,
      filedTo: filedTo || undefined,
    });
  };

  const executeSearch = async (criteria: SearchCriteria) => {
    try {
      // Convert jj/mm/aaaa dates to yyyy-MM-dd for the API if needed, or send as is if legacy API accepts iso dates.
      // Wait! The legacy API expects ISO dates (yyyy-MM-dd) for filedFrom/filedTo.
      const apiCriteria: SearchCriteria = {
        number: criteria.number,
        applicant: criteria.applicant,
        status: criteria.status,
      };

      if (criteria.filedFrom) {
        const d = parseJJMMAAAA(criteria.filedFrom);
        if (d) {
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          apiCriteria.filedFrom = `${yyyy}-${mm}-${dd}`;
        }
      }

      if (criteria.filedTo) {
        const d = parseJJMMAAAA(criteria.filedTo);
        if (d) {
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          apiCriteria.filedTo = `${yyyy}-${mm}-${dd}`;
        }
      }

      const res = await searchDossiers(apiCriteria);
      setResults(res);
    } catch (err) {
      setErrors(['Erreur lors de la communication avec le serveur']);
    }
  };

  const getStatusLabel = (statusVal: string) => {
    switch (statusVal) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return statusVal;
    }
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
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
                      <ul>
                        {errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    )}
                    <form onSubmit={validateAndSearch} method="get">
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
                                  <Link to={`/fiche?number=${encodeURIComponent(row.number)}`}>
                                    {row.number}
                                  </Link>
                                </td>
                                <td>{row.applicant}</td>
                                <td>{row.subject}</td>
                                <td>{getStatusLabel(row.status)}</td>
                                <td>{formatJJMMAAAA(row.filedOn)}</td>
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
};
