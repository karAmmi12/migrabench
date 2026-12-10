import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SearchRow } from '../../shared/types.js';
import { ApiFailure, search } from '../api.js';
import { ErrorList, ErrorView, Frame } from '../components/Frame.js';
import { Link, navigate } from '../router.js';

type Outcome =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'rows'; rows: SearchRow[] }
  | { kind: 'refused'; errors: string[] }
  | { kind: 'failed'; error: ApiFailure };

/**
 * Écran 1 : recherche de dossiers. `/recherche.do` montre le formulaire seul ;
 * `/rechercher.do` lance la recherche avec les critères de l'adresse.
 */
export function SearchPage({ runSearch, query }: { runSearch: boolean; query: string }) {
  const params = new URLSearchParams(query);
  const value = (name: string) => params.get(name) ?? '';
  const numberRef = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<Outcome>(runSearch ? { kind: 'loading' } : { kind: 'idle' });

  useEffect(() => {
    numberRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!runSearch) return;
    const abort = new AbortController();
    search(new URLSearchParams(query), abort.signal).then(
      (result) => {
        setOutcome('rows' in result ? { kind: 'rows', rows: result.rows } : { kind: 'refused', errors: result.errors });
      },
      (error: unknown) => {
        if ((error as Error).name !== 'AbortError') setOutcome({ kind: 'failed', error: error as ApiFailure });
      },
    );
    return () => abort.abort();
  }, [runSearch, query]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const name of ['number', 'applicant', 'status', 'filedFrom', 'filedTo']) {
      next.set(name, String(data.get(name) ?? ''));
    }
    navigate(`/rechercher.do?${next}`);
  };

  if (outcome.kind === 'failed') {
    return <ErrorView status={outcome.error.status} message={outcome.error.message} />;
  }

  return (
    <Frame title="Recherche de dossiers">
      <ErrorList errors={outcome.kind === 'refused' ? outcome.errors : []} />
      <form action="/rechercher.do" method="get" onSubmit={submit}>
        <table>
          <tbody>
            <tr>
              <td>
                <label htmlFor="number">Numéro</label>
              </td>
              <td>
                <input type="text" name="number" id="number" size={10} ref={numberRef} defaultValue={value('number')} />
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
                <select name="status" id="status" defaultValue={value('status')}>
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
      {outcome.kind === 'rows' && <Results rows={outcome.rows} />}
    </Frame>
  );
}

function Results({ rows }: { rows: SearchRow[] }) {
  if (rows.length === 0) return <p>Aucun dossier ne correspond à vos critères.</p>;
  return (
    <table className="results">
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
