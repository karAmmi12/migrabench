import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, STATUSES, type ResultRow } from '../shared/dossier.js';
import { searchDossiers } from './api';
import { Link, useNavigation } from './router';
import { ErrorScreen, Errors, Screen } from './Screen';

interface Values {
  number: string;
  applicant: string;
  status: string;
  filedFrom: string;
  filedTo: string;
}

const FIELDS = ['number', 'applicant', 'status', 'filedFrom', 'filedTo'] as const;

/** Valeurs du formulaire d'après l'adresse, comme le faisait Struts. */
function valuesFrom(search: string): Values {
  const query = new URLSearchParams(search);
  const get = (name: string) => query.get(name) ?? '';
  const status = get('status');
  return {
    number: get('number'),
    applicant: get('applicant'),
    // Une valeur inconnue ne sélectionne aucune option : le navigateur affiche « Tous ».
    status: (STATUSES as readonly string[]).includes(status) ? status : '',
    filedFrom: get('filedFrom'),
    filedTo: get('filedTo'),
  };
}

type Result =
  | { kind: 'none' }
  | { kind: 'rows'; rows: ResultRow[] }
  | { kind: 'invalid'; errors: string[] }
  | { kind: 'failed'; status: number; message: string };

/**
 * Écran 1. `/recherche.do` montre le formulaire seul ; `/rechercher.do?…`
 * lance la recherche. Les règles de saisie sont appliquées par la couche
 * serveur : une saisie refusée revient avec ses messages et sans résultats.
 */
export function SearchScreen() {
  const { pathname, search, navigate } = useNavigation();
  const [values, setValues] = useState(() => valuesFrom(search));
  const [result, setResult] = useState<Result>({ kind: 'none' });
  const numberField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    numberField.current?.focus();
    if (pathname !== '/rechercher.do') {
      return;
    }
    const controller = new AbortController();
    const submitted = valuesFrom(search);
    const query = new URLSearchParams();
    for (const name of FIELDS) {
      query.set(name, submitted[name]);
    }
    searchDossiers(query, controller.signal)
      .then((outcome) => {
        if (outcome.kind === 'ok') {
          setResult({ kind: 'rows', rows: outcome.body.results });
        } else if (outcome.kind === 'invalid') {
          setResult({ kind: 'invalid', errors: outcome.body.errors });
        } else {
          setResult({ kind: 'failed', status: outcome.status, message: outcome.message });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
    // L'écran est recréé à chaque navigation : ceci ne s'exécute qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const name of FIELDS) {
      query.set(name, values[name]);
    }
    navigate(`/rechercher.do?${query.toString()}`);
  };

  const set = (name: keyof Values) => (value: string) =>
    setValues((previous) => ({ ...previous, [name]: value }));

  if (result.kind === 'failed') {
    return <ErrorScreen status={result.status} message={result.message} />;
  }

  return (
    <Screen title="Recherche de dossiers">
      {result.kind === 'invalid' && <Errors messages={result.errors} />}
      <form name="searchForm" action="/rechercher.do" method="get" onSubmit={onSubmit}>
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
                  ref={numberField}
                  value={values.number}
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
                  value={values.applicant}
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
                  value={values.status}
                  onChange={(e) => set('status')(e.target.value)}
                >
                  <option value="">Tous</option>
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_LABELS[status]}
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
                  value={values.filedFrom}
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
                  value={values.filedTo}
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
      {result.kind === 'rows' &&
        (result.rows.length === 0 ? (
          <p>Aucun dossier ne correspond à vos critères.</p>
        ) : (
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
              {result.rows.map((row) => (
                <tr key={row.number}>
                  <td>
                    <Link to={`/fiche.do?number=${encodeURIComponent(row.number)}`}>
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
        ))}
    </Screen>
  );
}
