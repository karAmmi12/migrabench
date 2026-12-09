import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SearchRow } from '../../server/types';
import { ApiError, ValidationError, searchDossiers } from '../api';
import { ErrorPage, Errors, Page } from '../components';
import { Link, navigate } from '../router';

const FIELDS = ['number', 'applicant', 'status', 'filedFrom', 'filedTo'] as const;
const STATUSES = [
  ['', 'Tous'],
  ['BROUILLON', 'Brouillon'],
  ['EN_INSTRUCTION', 'En instruction'],
  ['REMIS', 'Remis'],
] as const;

type Outcome =
  | { kind: 'loading' }
  | { kind: 'form' } // formulaire seul : ouverture de l'écran
  | { kind: 'results'; rows: SearchRow[] }
  | { kind: 'refused'; errors: string[] }
  | { kind: 'error'; error: ApiError };

/**
 * Écran 1. `search` vaut `null` à l'ouverture (formulaire seul) et porte les
 * critères une fois la recherche demandée (`?…` de `/rechercher.do`). L'écran est
 * recréé à chaque navigation, comme une page rechargée.
 */
export function RechercheScreen({ search }: { search: string | null }) {
  const params = useMemo(() => (search === null ? null : new URLSearchParams(search)), [search]);
  const [outcome, setOutcome] = useState<Outcome>(params ? { kind: 'loading' } : { kind: 'form' });
  const numberRef = useRef<HTMLInputElement>(null);

  const value = (name: (typeof FIELDS)[number]) => params?.get(name) ?? '';
  const knownStatus = STATUSES.some(([code]) => code === value('status')) ? value('status') : '';

  useEffect(() => {
    numberRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!params) return;
    let current = true;
    const query = new URLSearchParams();
    for (const name of FIELDS) query.set(name, params.get(name) ?? '');
    searchDossiers(`?${query.toString()}`).then(
      (response) => current && setOutcome({ kind: 'results', rows: response.dossiers }),
      (error: unknown) => {
        if (!current) return;
        if (error instanceof ValidationError) setOutcome({ kind: 'refused', errors: error.failure.errors });
        else setOutcome({ kind: 'error', error: error instanceof ApiError ? error : new ApiError(500, '') });
      },
    );
    return () => {
      current = false;
    };
  }, [params]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const query = new URLSearchParams();
    for (const name of FIELDS) query.set(name, String(data.get(name) ?? ''));
    navigate(`/rechercher.do?${query.toString()}`);
  };

  if (outcome.kind === 'error') return <ErrorPage error={outcome.error} />;

  return (
    <Page title="Recherche de dossiers">
      {outcome.kind === 'refused' ? <Errors messages={outcome.errors} /> : null}
      <form name="searchForm" method="get" action="/rechercher.do" onSubmit={onSubmit}>
        <table className="form">
          <tbody>
            <tr>
              <td>
                <label htmlFor="number">Numéro</label>
              </td>
              <td>
                <input type="text" name="number" id="number" size={10} defaultValue={value('number')} ref={numberRef} />
              </td>
            </tr>
            <tr>
              <td>
                <label htmlFor="applicant">Demandeur</label>
              </td>
              <td>
                <input type="text" name="applicant" id="applicant" size={30} defaultValue={value('applicant')} />
              </td>
            </tr>
            <tr>
              <td>
                <label htmlFor="status">Statut</label>
              </td>
              <td>
                <select name="status" id="status" defaultValue={knownStatus}>
                  {STATUSES.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              <td>
                <label htmlFor="filedFrom">Déposé du</label>
              </td>
              <td>
                <input type="text" name="filedFrom" id="filedFrom" size={10} defaultValue={value('filedFrom')} />
              </td>
            </tr>
            <tr>
              <td>
                <label htmlFor="filedTo">Déposé au</label>
              </td>
              <td>
                <input type="text" name="filedTo" id="filedTo" size={10} defaultValue={value('filedTo')} />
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
      {outcome.kind === 'results' ? <Results rows={outcome.rows} /> : null}
    </Page>
  );
}

function Results({ rows }: { rows: SearchRow[] }) {
  if (rows.length === 0) return <p>Aucun dossier ne correspond à vos critères.</p>;
  return (
    <table className="results">
      <tbody>
        <tr>
          <th>Numéro</th>
          <th>Demandeur</th>
          <th>Objet</th>
          <th>Statut</th>
          <th>Déposé le</th>
        </tr>
        {rows.map((row) => (
          <tr key={row.number}>
            <td>
              <Link to={`/fiche.do?number=${encodeURIComponent(row.number)}`}>{row.number}</Link>
            </td>
            <td>{row.applicant}</td>
            <td>{row.subject}</td>
            <td>{row.statusLabel}</td>
            <td>{row.filedOn}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
