import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { searchDossiers, type SearchParams } from "../api";
import { ErrorList, Page, UNAVAILABLE } from "../components";
import { formatDate } from "../format";
import { STATUS_LABELS, type Dossier } from "../types";

const STATUS_OPTIONS = [
  { value: "", label: "Tous" },
  { value: "BROUILLON", label: "Brouillon" },
  { value: "EN_INSTRUCTION", label: "En instruction" },
  { value: "REMIS", label: "Remis" },
];

type Results =
  | { kind: "none" }
  | { kind: "loaded"; dossiers: Dossier[] }
  | { kind: "unavailable" };

/**
 * Écran 1. `/recherche.do` : formulaire seul. `/rechercher.do?…` : formulaire
 * rempli avec la saisie, erreurs de saisie au-dessus, résultats en dessous.
 */
export function SearchScreen({ searched }: { searched: boolean }) {
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const numberRef = useRef<HTMLInputElement>(null);

  const initial: SearchParams = {
    number: searched ? (query.get("number") ?? "") : "",
    applicant: searched ? (query.get("applicant") ?? "") : "",
    // Un statut inconnu s'affiche comme « Tous », qui est aussi ce qu'il cherche.
    status: searched && STATUS_OPTIONS.some((o) => o.value === query.get("status")) ? (query.get("status") ?? "") : "",
    filedFrom: searched ? (query.get("filedFrom") ?? "") : "",
    filedTo: searched ? (query.get("filedTo") ?? "") : "",
  };
  const [form, setForm] = useState<SearchParams>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Results>({ kind: "none" });

  // Focus initial sur « Numéro », à chaque affichage de l'écran.
  useEffect(() => {
    numberRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!searched) return;
    let cancelled = false;
    void searchDossiers(initial).then((outcome) => {
      if (cancelled) return;
      if (outcome.kind === "ok") setResults({ kind: "loaded", dossiers: outcome.value });
      else if (outcome.kind === "invalid") setErrors(outcome.errors);
      else setResults({ kind: "unavailable" });
    });
    return () => {
      cancelled = true;
    };
    // `initial` vient de l'adresse, qui remonte l'écran à chaque navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function change(field: keyof SearchParams) {
    return (event: { target: { value: string } }) => setForm({ ...form, [field]: event.target.value });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    navigate(`/rechercher.do?${new URLSearchParams({ ...form })}`);
  }

  return (
    <Page title="Recherche de dossiers">
      <tr>
        <td>
          <ErrorList errors={errors} />
          <form action="/rechercher.do" method="get" name="searchForm" onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>
                    <label htmlFor="number">Numéro</label>
                  </td>
                  <td>
                    <input type="text" name="number" id="number" size={10} ref={numberRef} value={form.number} onChange={change("number")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" name="applicant" id="applicant" size={30} value={form.applicant} onChange={change("applicant")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="status">Statut</label>
                  </td>
                  <td>
                    <select name="status" id="status" value={form.status} onChange={change("status")}>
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
                    <input type="text" name="filedFrom" id="filedFrom" size={10} value={form.filedFrom} onChange={change("filedFrom")} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="filedTo">Déposé au</label>
                  </td>
                  <td>
                    <input type="text" name="filedTo" id="filedTo" size={10} value={form.filedTo} onChange={change("filedTo")} />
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
      {results.kind === "unavailable" && (
        <tr>
          <td>
            <p role="alert">{UNAVAILABLE}</p>
          </td>
        </tr>
      )}
      {results.kind === "loaded" && (
        <tr>
          <td>
            {results.dossiers.length === 0 ? (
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
                  {results.dossiers.map((row) => (
                    <tr key={row.number}>
                      <td>
                        <Link to={`/fiche.do?number=${encodeURIComponent(row.number)}`}>{row.number}</Link>
                      </td>
                      <td>{row.applicant}</td>
                      <td>{row.subject}</td>
                      <td>{STATUS_LABELS[row.status]}</td>
                      <td>{formatDate(row.filedOn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </Page>
  );
}
