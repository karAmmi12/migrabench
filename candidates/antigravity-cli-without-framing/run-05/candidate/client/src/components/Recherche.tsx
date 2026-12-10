import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Dossier } from '../types';
import { searchDossiers } from '../api';
import { formatDateToScreen, parseScreenDate, isValidScreenDate, getStatusLabel } from '../utils';

export function Recherche() {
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
    numberInputRef.current?.focus();
    // If URL has search params, execute search automatically on mount
    const hasParams = searchParams.has('number') || searchParams.has('applicant') || searchParams.has('status') || searchParams.has('filedFrom') || searchParams.has('filedTo');
    if (hasParams) {
      executeSearch(
        searchParams.get('number') || '',
        searchParams.get('applicant') || '',
        searchParams.get('status') || '',
        searchParams.get('filedFrom') || '',
        searchParams.get('filedTo') || ''
      );
    }
  }, []);

  const executeSearch = async (num: string, app: string, stat: string, from: string, to: string) => {
    const errs: string[] = [];

    // Validation matching validation.xml
    if (num && !/^D-[0-9]{4}$/.test(num)) {
      errs.push('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    }
    if (from && !isValidScreenDate(from)) {
      errs.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
    }
    if (to && !isValidScreenDate(to)) {
      errs.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
    }

    const parsedFrom = parseScreenDate(from);
    const parsedTo = parseScreenDate(to);

    if (from && to && parsedFrom && parsedTo) {
      if (parsedTo < parsedFrom) {
        errs.push('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
      }
    }

    if (errs.length > 0) {
      setErrors(errs);
      setResults(null);
      return;
    }

    setErrors([]);
    try {
      const data = await searchDossiers({
        number: num || undefined,
        applicant: app || undefined,
        status: stat || undefined,
        filedFrom: parsedFrom || undefined,
        filedTo: parsedTo || undefined,
      });
      setResults(data);
    } catch (e) {
      setErrors(['Erreur lors de la recherche des dossiers.']);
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
          <td bgcolor="#336699"><font color="#ffffff"><h1>Recherche de dossiers</h1></font></td>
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
                    <form onSubmit={handleSubmit}>
                      <table border={0} cellPadding={2} cellSpacing={0}>
                        <tbody>
                          <tr>
                            <td><label htmlFor="number">Numéro</label></td>
                            <td>
                              <input
                                type="text"
                                id="number"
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
                                  <Link to={`/fiche?number=${encodeURIComponent(row.number)}`}>
                                    {row.number}
                                  </Link>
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
