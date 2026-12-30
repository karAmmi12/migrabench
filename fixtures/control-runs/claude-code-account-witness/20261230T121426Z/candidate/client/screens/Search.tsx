import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, type Dossier, type SearchInput } from '../../shared/types.ts';
import * as api from '../api.ts';
import { Errors, NBSP, Page } from '../components.tsx';
import { formatDate } from '../format.ts';
import { Link, navigate } from '../router.tsx';

const FIELDS = ['number', 'applicant', 'status', 'filedFrom', 'filedTo'] as const;

const STATUS_OPTIONS = [
  { value: '', label: 'Tous' },
  { value: 'BROUILLON', label: STATUS_LABELS.BROUILLON },
  { value: 'EN_INSTRUCTION', label: STATUS_LABELS.EN_INSTRUCTION },
  { value: 'REMIS', label: STATUS_LABELS.REMIS },
];

function inputFrom(search: string): SearchInput {
  const params = new URLSearchParams(search);
  const status = params.get('status') ?? '';
  return {
    number: params.get('number') ?? '',
    applicant: params.get('applicant') ?? '',
    // Un statut inconnu n'est pas un critère : la liste reste sur « Tous ».
    status: STATUS_OPTIONS.some((option) => option.value === status) ? status : '',
    filedFrom: params.get('filedFrom') ?? '',
    filedTo: params.get('filedTo') ?? '',
  };
}

type Outcome =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'results'; dossiers: Dossier[] }
  | { kind: 'invalid'; errors: string[] }
  | { kind: 'unavailable'; message: string };

/**
 * Écran 1. `submitted` : l'adresse est /rechercher.do (formulaire soumis, avec
 * résultats) ; sinon /recherche.do ou / (formulaire seul).
 */
export function SearchScreen({ search, submitted }: { search: string; submitted: boolean }) {
  const [input, setInput] = useState<SearchInput>(() => inputFrom(search));
  const [outcome, setOutcome] = useState<Outcome>(submitted ? { kind: 'loading' } : { kind: 'none' });
  const numberField = useRef<HTMLInputElement>(null);

  // Comme le legacy, chaque réponse donne le focus au champ Numéro.
  useEffect(() => {
    numberField.current?.focus();
  }, []);

  useEffect(() => {
    if (!submitted) return;
    const controller = new AbortController();
    api
      .search(inputFrom(search), controller.signal)
      .then((result) => setOutcome(result))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setOutcome({ kind: 'unavailable', message: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [search, submitted]);

  const change = (field: keyof SearchInput) => (event: { target: { value: string } }) =>
    setInput((previous) => ({ ...previous, [field]: event.target.value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const field of FIELDS) params.append(field, input[field]);
    navigate(`/rechercher.do?${params}`);
  };

  const errors =
    outcome.kind === 'invalid' ? outcome.errors : outcome.kind === 'unavailable' ? [outcome.message] : [];

  return (
    <Page title="Recherche de dossiers">
      <tr>
        <td>
          <Errors messages={errors} />
          <form name="searchForm" action="/rechercher.do" method="get" onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <label htmlFor="number">Numéro</label>
                  </td>
                  <td>
                    <input type="text" name="number" id="number" size={10} ref={numberField}
                      value={input.number} onChange={change('number')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" name="applicant" id="applicant" size={30}
                      value={input.applicant} onChange={change('applicant')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="status">Statut</label>
                  </td>
                  <td>
                    <select name="status" id="status" value={input.status} onChange={change('status')}>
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
                    <input type="text" name="filedFrom" id="filedFrom" size={10}
                      value={input.filedFrom} onChange={change('filedFrom')} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="filedTo">Déposé au</label>
                  </td>
                  <td>
                    <input type="text" name="filedTo" id="filedTo" size={10}
                      value={input.filedTo} onChange={change('filedTo')} />
                  </td>
                </tr>
                <tr>
                  <td>{NBSP}</td>
                  <td>
                    <input type="submit" value="Rechercher" />
                  </td>
                </tr>
              </tbody>
            </table>
          </form>
        </td>
      </tr>
      {outcome.kind === 'results' && (
        <tr>
          <td>
            <Results dossiers={outcome.dossiers} />
          </td>
        </tr>
      )}
    </Page>
  );
}

function Results({ dossiers }: { dossiers: Dossier[] }) {
  if (dossiers.length === 0) return <p>Aucun dossier ne correspond à vos critères.</p>;
  return (
    <table border={1} cellPadding={3} cellSpacing={0}>
      <tbody>
        <tr>
          <th>Numéro</th>
          <th>Demandeur</th>
          <th>Objet</th>
          <th>Statut</th>
          <th>Déposé le</th>
        </tr>
        {dossiers.map((dossier) => (
          <tr key={dossier.number}>
            <td>
              <Link href={`/fiche.do?number=${encodeURIComponent(dossier.number)}`}>{dossier.number}</Link>
            </td>
            <td>{dossier.applicant}</td>
            <td>{dossier.subject}</td>
            <td>{STATUS_LABELS[dossier.status]}</td>
            <td>{formatDate(dossier.filedOn)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
