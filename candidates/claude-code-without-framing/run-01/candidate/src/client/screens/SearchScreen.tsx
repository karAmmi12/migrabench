import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "../api";
import { ErrorList, Screen } from "../components/Screen";
import { AppLink } from "../components/AppLink";
import { navigate } from "../router";
import type { SearchResponse, SearchRow, ValidationErrorResponse } from "../../shared/types";
import { ErrorScreen } from "./ErrorScreen";

const STATUSES: ReadonlyArray<readonly [string, string]> = [
  ["", "Tous"],
  ["BROUILLON", "Brouillon"],
  ["EN_INSTRUCTION", "En instruction"],
  ["REMIS", "Remis"],
];

type Outcome =
  | { kind: "none" }
  | { kind: "errors"; errors: string[] }
  | { kind: "results"; rows: SearchRow[] }
  | { kind: "failed"; status: number };

/**
 * Écran 1. Sans `query` (/recherche.do, /) : le formulaire seul. Avec
 * `query` (/rechercher.do?…) : la saisie est contrôlée, puis les résultats
 * s'affichent sous le formulaire, qui garde les valeurs saisies.
 */
export function SearchScreen({ query }: { query: URLSearchParams | null }) {
  const [values, setValues] = useState({
    number: query?.get("number") ?? "",
    applicant: query?.get("applicant") ?? "",
    status: STATUSES.some(([value]) => value === query?.get("status")) ? (query?.get("status") ?? "") : "",
    filedFrom: query?.get("filedFrom") ?? "",
    filedTo: query?.get("filedTo") ?? "",
  });
  const [outcome, setOutcome] = useState<Outcome>({ kind: "none" });
  const numberInput = useRef<HTMLInputElement>(null);

  // Le champ « Numéro » prend le focus à l'ouverture de l'écran.
  useEffect(() => {
    numberInput.current?.focus();
  }, []);

  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    for (const name of ["number", "applicant", "status", "filedFrom", "filedTo"]) {
      params.set(name, query.get(name) ?? "");
    }
    callApi<SearchResponse | ValidationErrorResponse>("GET", `/api/dossiers?${params}`, undefined, controller.signal)
      .then(({ status, data }) => {
        if (status === 200) setOutcome({ kind: "results", rows: (data as SearchResponse).dossiers });
        else if (status === 422) setOutcome({ kind: "errors", errors: (data as ValidationErrorResponse).errors });
        else setOutcome({ kind: "failed", status });
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") setOutcome({ kind: "failed", status: 0 });
      });
    return () => controller.abort();
  }, [query]);

  if (outcome.kind === "failed") return <ErrorScreen status={outcome.status} />;

  function change(name: keyof typeof values) {
    return (event: { target: { value: string } }) => setValues((old) => ({ ...old, [name]: event.target.value }));
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(values)) params.set(name, value);
    navigate(`/rechercher.do?${params}`);
  }

  return (
    <Screen title="Recherche de dossiers">
      <tr>
        <td>
          {outcome.kind === "errors" && <ErrorList errors={outcome.errors} />}
          <form name="searchForm" method="get" action="/rechercher.do" onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <label htmlFor="number">Numéro</label>
                  </td>
                  <td>
                    <input type="text" name="number" id="number" size={10} ref={numberInput}
                      value={values.number} onChange={change("number")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" name="applicant" id="applicant" size={30}
                      value={values.applicant} onChange={change("applicant")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="status">Statut</label>
                  </td>
                  <td>
                    <select name="status" id="status" value={values.status} onChange={change("status")}>
                      {STATUSES.map(([value, label]) => (
                        <option key={value} value={value}>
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
                    <input type="text" name="filedFrom" id="filedFrom" size={10}
                      value={values.filedFrom} onChange={change("filedFrom")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="filedTo">Déposé au</label>
                  </td>
                  <td>
                    <input type="text" name="filedTo" id="filedTo" size={10}
                      value={values.filedTo} onChange={change("filedTo")} />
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
      {outcome.kind === "results" && (
        <tr>
          <td>
            {outcome.rows.length === 0 ? (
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
                  {outcome.rows.map((row) => (
                    <tr key={row.number}>
                      <td>
                        <AppLink href={`/fiche.do?number=${encodeURIComponent(row.number)}`}>{row.number}</AppLink>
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
