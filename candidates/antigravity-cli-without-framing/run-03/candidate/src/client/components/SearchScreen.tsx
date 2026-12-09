import React, { useState, useEffect, useRef } from 'react';
import { Dossier, Status } from '../types';

interface SearchScreenProps {
  onNavigate: (path: string) => void;
}

export const SearchScreen: React.FC<SearchScreenProps> = ({ onNavigate }) => {
  const [number, setNumber] = useState('');
  const [applicant, setApplicant] = useState('');
  const [status, setStatus] = useState<string>('');
  const [filedFrom, setFiledFrom] = useState('');
  const [filedTo, setFiledTo] = useState('');

  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Dossier[] | null>(null);
  const numberInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    numberInputRef.current?.focus();
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: string[] = [];

    // Validation rules matching validation.xml
    const numberTrimmed = number.trim();
    if (numberTrimmed !== '' && !/^D-\d{4}$/.test(numberTrimmed)) {
      newErrors.push('Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.');
    }

    const isValidDate = (d: string) => /^\d{2}\/\d{2}\/\d{4}$/.test(d);

    let parsedFromDate: Date | null = null;
    if (filedFrom.trim() !== '') {
      if (!isValidDate(filedFrom)) {
        newErrors.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
      } else {
        const [d, m, y] = filedFrom.split('/').map(Number);
        parsedFromDate = new Date(y, m - 1, d);
        if (parsedFromDate.getFullYear() !== y || parsedFromDate.getMonth() !== m - 1 || parsedFromDate.getDate() !== d) {
          newErrors.push('La date « Déposé du » doit être au format jj/mm/aaaa.');
        }
      }
    }

    let parsedToDate: Date | null = null;
    if (filedTo.trim() !== '') {
      if (!isValidDate(filedTo)) {
        newErrors.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
      } else {
        const [d, m, y] = filedTo.split('/').map(Number);
        parsedToDate = new Date(y, m - 1, d);
        if (parsedToDate.getFullYear() !== y || parsedToDate.getMonth() !== m - 1 || parsedToDate.getDate() !== d) {
          newErrors.push('La date « Déposé au » doit être au format jj/mm/aaaa.');
        }
      }
    }

    if (parsedFromDate && parsedToDate && newErrors.length === 0) {
      if (parsedToDate < parsedFromDate) {
        newErrors.push('La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».');
      }
    }

    if (newErrors.length > 0) {
      setErrors(newErrors);
      setResults(null);
      return;
    }

    setErrors([]);

    // Build query params
    const params = new URLSearchParams();
    if (number.trim()) params.append('number', number.trim());
    if (applicant.trim()) params.append('applicant', applicant.trim());
    if (status) params.append('status', status);

    const screenDateToIso = (dStr: string) => {
      const [d, m, y] = dStr.split('/');
      return `${y}-${m}-${d}`;
    };

    if (filedFrom.trim()) params.append('filedFrom', screenDateToIso(filedFrom));
    if (filedTo.trim()) params.append('filedTo', screenDateToIso(filedTo));

    try {
      const res = await fetch(`/api/dossiers?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setResults(data.dossiers || []);
      } else {
        setResults([]);
      }
    } catch (err) {
      console.error('Search error:', err);
      setResults([]);
    }
  };

  const getStatusLabel = (s: Status) => {
    switch (s) {
      case 'BROUILLON': return 'Brouillon';
      case 'EN_INSTRUCTION': return 'En instruction';
      case 'REMIS': return 'Remis';
      default: return s;
    }
  };

  const formatIsoDateToScreen = (iso: string) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  };

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td bgColor="#336699">
            <font color="#ffffff"><h1>Recherche de dossiers</h1></font>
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
                    <form onSubmit={handleSearch}>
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
                                onChange={e => setNumber(e.target.value)}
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
                                onChange={e => setApplicant(e.target.value)}
                              />
                            </td>
                          </tr>
                          <tr>
                            <td><label htmlFor="status">Statut</label></td>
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
                            <td><label htmlFor="filedFrom">Déposé du</label></td>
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
                            <td><label htmlFor="filedTo">Déposé au</label></td>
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
                            {results.map(row => (
                              <tr key={row.number}>
                                <td>
                                  <a
                                    href={`/fiche?number=${row.number}`}
                                    onClick={e => {
                                      e.preventDefault();
                                      onNavigate(`/fiche?number=${row.number}`);
                                    }}
                                  >
                                    {row.number}
                                  </a>
                                </td>
                                <td>{row.applicant}</td>
                                <td>{row.subject}</td>
                                <td>{getStatusLabel(row.status)}</td>
                                <td>{formatIsoDateToScreen(row.filedOn)}</td>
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
