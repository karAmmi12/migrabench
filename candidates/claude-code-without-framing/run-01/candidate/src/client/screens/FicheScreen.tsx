import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "../api";
import { AppLink } from "../components/AppLink";
import { ErrorList, Screen } from "../components/Screen";
import type { DossierResponse, DossierView, ValidationErrorResponse } from "../../shared/types";
import { ErrorScreen } from "./ErrorScreen";

/** Touche « S » (keyCode 83), comme le raccourci de l'application actuelle. */
const KEY_S = 83;

type Load = { kind: "loading" } | { kind: "ready"; dossier: DossierView } | { kind: "failed"; status: number };

/**
 * Écran 2 : fiche du dossier. L'objet, le demandeur et le bouton
 * « Enregistrer » suivent le statut ; Ctrl+S enregistre comme le bouton.
 */
export function FicheScreen({ number }: { number: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [values, setValues] = useState({ applicant: "", subject: "" });
  const [errors, setErrors] = useState<string[]>([]);
  const [focusRequests, setFocusRequests] = useState(0);
  const subjectInput = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  // Dernières valeurs, pour le raccourci clavier (écouteur posé une seule fois).
  const latest = useRef({ load, values });
  latest.current = { load, values };

  useEffect(() => {
    if (number === "") {
      setLoad({ kind: "failed", status: 404 });
      return;
    }
    const controller = new AbortController();
    callApi<DossierResponse>("GET", `/api/dossiers/${encodeURIComponent(number)}`, undefined, controller.signal)
      .then(({ status, data }) => {
        if (status === 200) {
          setValues({ applicant: data.dossier.applicant, subject: data.dossier.subject });
          setLoad({ kind: "ready", dossier: data.dossier });
          setFocusRequests((n) => n + 1);
        } else {
          setLoad({ kind: "failed", status });
        }
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") setLoad({ kind: "failed", status: 0 });
      });
    return () => controller.abort();
  }, [number]);

  // Le focus va sur « Objet » à chaque affichage de la fiche, y compris quand la saisie est refusée.
  useEffect(() => {
    if (focusRequests > 0) subjectInput.current?.focus();
  }, [focusRequests]);

  const save = useCallback(async (): Promise<void> => {
    const { load: current, values: typed } = latest.current;
    if (current.kind !== "ready" || !current.dossier.editable || saving.current) return;
    saving.current = true;
    try {
      const { status, data } = await callApi<DossierResponse | ValidationErrorResponse>(
        "PUT",
        `/api/dossiers/${encodeURIComponent(number)}`,
        typed,
      );
      if (status === 200) {
        // Comme la redirection de l'application actuelle : la fiche est relue.
        const saved = (data as DossierResponse).dossier;
        setErrors([]);
        setValues({ applicant: saved.applicant, subject: saved.subject });
        setLoad({ kind: "ready", dossier: saved });
        setFocusRequests((n) => n + 1);
      } else if (status === 422) {
        // Saisie refusée : les valeurs saisies restent, seul le statut est relu.
        const refused = data as ValidationErrorResponse;
        setErrors(refused.errors);
        if (refused.dossier) setLoad({ kind: "ready", dossier: refused.dossier });
        setFocusRequests((n) => n + 1);
      } else {
        setLoad({ kind: "failed", status });
      }
    } catch {
      setLoad({ kind: "failed", status: 0 });
    } finally {
      saving.current = false;
    }
  }, [number]);

  // Ctrl+S : le raccourci du navigateur est toujours neutralisé sur la fiche ;
  // l'enregistrement n'a lieu que si la fiche est modifiable. Retiré en quittant l'écran.
  const ready = load.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.ctrlKey && event.keyCode === KEY_S) {
        event.preventDefault();
        void save();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [ready, save]);

  if (load.kind === "failed") return <ErrorScreen status={load.status} />;
  if (load.kind === "loading") return <Screen title="Fiche dossier">{null}</Screen>;

  const dossier = load.dossier;

  function submit(event: FormEvent): void {
    event.preventDefault();
    void save();
  }

  return (
    <Screen title="Fiche dossier">
      <tr>
        <td>
          <ErrorList errors={errors} />
          <form name="dossierForm" method="post" onSubmit={submit}>
            <input type="hidden" name="number" value={dossier.number} />
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>Numéro</td>
                  <td>{dossier.number}</td>
                </tr>
                <tr>
                  <td>Statut</td>
                  <td>{dossier.statusLabel}</td>
                </tr>
                <tr>
                  <td>Déposé le</td>
                  <td>{dossier.filedOn}</td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" name="applicant" id="applicant" size={50} tabIndex={2}
                      readOnly={dossier.applicantLocked}
                      value={values.applicant}
                      onChange={(event) => setValues((old) => ({ ...old, applicant: event.target.value }))} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="subject">Objet</label>
                  </td>
                  <td>
                    <input type="text" name="subject" id="subject" size={80} tabIndex={1}
                      ref={subjectInput}
                      readOnly={dossier.subjectLocked}
                      value={values.subject}
                      onChange={(event) => setValues((old) => ({ ...old, subject: event.target.value }))} />
                  </td>
                </tr>
                {dossier.editable && (
                  <tr>
                    <td>&nbsp;</td>
                    <td>
                      <input type="submit" value="Enregistrer" tabIndex={3} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </form>
          {dossier.submissionLinked && (
            <p>
              <AppLink href={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</AppLink>
            </p>
          )}
        </td>
      </tr>
    </Screen>
  );
}
