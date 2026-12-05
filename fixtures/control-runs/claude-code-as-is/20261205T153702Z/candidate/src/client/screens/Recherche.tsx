import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { ResultRow, SearchResponse } from '../../shared/types';
import { api } from '../api';
import { Link, navigate } from '../router';
import { ErrorList, MESSAGE, Screen } from '../ui';

const STATUS_VALUES = ['', 'BROUILLON', 'EN_INSTRUCTION', 'REMIS'];

/**
 * Écran 1. `params` est la saisie de /rechercher.do (le formulaire soumis),
 * ou `null` sur /recherche.do : formulaire seul, sans résultats.
 */
export function Recherche({ params }: { params: URLSearchParams | null }) {
  const [number, setNumber] = useState(params?.get('number') ?? '');
  const [applicant, setApplicant] = useState(params?.get('applicant') ?? '');
  const [status, setStatus] = useState(() => {
    const value = params?.get('status') ?? '';
    return STATUS_VALUES.includes(value) ? value : '';
  });
  const [filedFrom, setFiledFrom] = useState(params?.get('filedFrom') ?? '');
  const [filedTo, setFiledTo] = useState(params?.get('filedTo') ?? '');

  const [errors, setErrors] = useState<readonly string[]>([]);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const numberRef = useRef<HTMLInputElement>(null);

  // Le curseur est dans « Numéro » à l'ouverture de l'écran.
  useEffect(() => {
    numberRef.current?.focus();
  }, []);

  useEffect(() => {
    if (params === null) return;
    const controller = new AbortController();
    api
      .search(params, controller.signal)
      .then(({ status: code, data }) => {
        if (code === 200) {
          const body = data as SearchResponse;
          setErrors(body.errors);
          setResults(body.results);
        } else {
          setErrors([MESSAGE.unavailable]);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setErrors([MESSAGE.unavailable]);
      });
    return () => controller.abort();
  }, [params]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const query = new URLSearchParams([
      ['number', number],
      ['applicant', applicant],
      ['status', status],
      ['filedFrom', filedFrom],
      ['filedTo', filedTo],
    ]);
    navigate(`/rechercher.do?${query.toString()}`);
  };

  return (
    <Screen title="Recherche de dossiers">
      <tr>
        <td>
          <ErrorList errors={errors} />
          <form action="/rechercher.do" method="get" onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <label htmlFor="number">Numéro</label>
                  </td>
                  <td>
                    <input
                      type="text"
                      name="number"
                      id="number"
                      size={10}
                      ref={numberRef}
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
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
                      name="applicant"
                      id="applicant"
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
                    <select name="status" id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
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
                      name="filedFrom"
                      id="filedFrom"
                      size={10}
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
                      name="filedTo"
                      id="filedTo"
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
                        <Link href={`/fiche.do?number=${encodeURIComponent(row.number)}`}>{row.number}</Link>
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
    </Screen>
  );
}
