import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, search, searchQueryString, ValidationError } from './api';
import { Errors, ErrorScreen, Screen, useFocusOnLoad } from './components';
import { Link, useRouter } from './router';
import type { SearchQuery, SearchRow } from '../shared/types';

const STATUS_OPTIONS = [
  { value: '', label: 'Tous' },
  { value: 'BROUILLON', label: 'Brouillon' },
  { value: 'EN_INSTRUCTION', label: 'En instruction' },
  { value: 'REMIS', label: 'Remis' },
];

function queryOf(search: string): SearchQuery {
  const params = new URLSearchParams(search);
  return {
    number: params.get('number') ?? '',
    applicant: params.get('applicant') ?? '',
    status: params.get('status') ?? '',
    filedFrom: params.get('filedFrom') ?? '',
    filedTo: params.get('filedTo') ?? '',
  };
}

type Outcome =
  | { kind: 'form' }
  | { kind: 'loading' }
  | { kind: 'results'; rows: SearchRow[] }
  | { kind: 'refused'; errors: string[] }
  | { kind: 'failed'; status: number; message: string };

/** Écran 1 : recherche de dossiers. Sans critères soumis, le formulaire seul. */
export function SearchScreen({ submitted }: { submitted: boolean }) {
  const { location, navigate } = useRouter();
  const [form, setForm] = useState<SearchQuery>(() => queryOf(location.search));
  const [outcome, setOutcome] = useState<Outcome>(submitted ? { kind: 'loading' } : { kind: 'form' });
  const numberRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!submitted) {
      return;
    }
    let current = true;
    search(queryOf(location.search)).then(
      (response) => current && setOutcome({ kind: 'results', rows: response.results }),
      (error: unknown) => {
        if (!current) return;
        if (error instanceof ValidationError) {
          setOutcome({ kind: 'refused', errors: error.failure.errors });
        } else if (error instanceof ApiError) {
          setOutcome({ kind: 'failed', status: error.status, message: error.message });
        } else {
          setOutcome({ kind: 'failed', status: 0, message: '' });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [submitted, location.search]);

  useFocusOnLoad(numberRef, outcome.kind !== 'loading');

  if (outcome.kind === 'failed') {
    return <ErrorScreen status={outcome.status} message={outcome.message} />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/rechercher.do?${searchQueryString(form)}`);
  };
  const set = (field: keyof SearchQuery) => (value: string) => setForm((f) => ({ ...f, [field]: value }));

  return (
    <Screen title="Recherche de dossiers">
      {outcome.kind === 'refused' && <Errors messages={outcome.errors} />}
      <form action="/rechercher.do" method="get" onSubmit={onSubmit} noValidate>
        <table className="fields">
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
                  value={form.number}
                  onChange={(e) => set('number')(e.target.value)}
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
                  value={form.applicant}
                  onChange={(e) => set('applicant')(e.target.value)}
                />
              </td>
            </tr>
            <tr>
              <td>
                <label htmlFor="status">Statut</label>
              </td>
              <td>
                <select
                  name="status"
                  id="status"
                  value={form.status}
                  onChange={(e) => set('status')(e.target.value)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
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
                <input
                  type="text"
                  name="filedFrom"
                  id="filedFrom"
                  size={10}
                  value={form.filedFrom}
                  onChange={(e) => set('filedFrom')(e.target.value)}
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
                  value={form.filedTo}
                  onChange={(e) => set('filedTo')(e.target.value)}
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
      {outcome.kind === 'results' && <Results rows={outcome.rows} />}
    </Screen>
  );
}

function Results({ rows }: { rows: SearchRow[] }) {
  if (rows.length === 0) {
    return <p>Aucun dossier ne correspond à vos critères.</p>;
  }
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
  );
}
