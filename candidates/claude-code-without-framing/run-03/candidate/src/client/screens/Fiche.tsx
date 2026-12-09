import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { readDossier, saveDossier } from "../api";
import { ErrorList, Page, UNAVAILABLE } from "../components";
import { formatDate } from "../format";
import { isApplicantLocked, isEditable, isSubjectLocked, STATUS_LABELS, type Dossier } from "../types";

const REFUSED = "L'enregistrement est refusé : le statut du dossier ne permet plus de modifier ce champ.";

type Load = { kind: "loading" } | { kind: "notFound" } | { kind: "unavailable" } | { kind: "loaded"; dossier: Dossier };

/** Écran 2 : fiche du dossier `?number=`. */
export function FicheScreen() {
  const [query] = useSearchParams();
  const number = query.get("number") ?? "";
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [applicant, setApplicant] = useState("");
  const [subject, setSubject] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const subjectRef = useRef<HTMLInputElement>(null);
  const saving = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void readDossier(number).then((outcome) => {
      if (cancelled) return;
      if (outcome.kind === "ok") {
        setApplicant(outcome.value.dossier.applicant);
        setSubject(outcome.value.dossier.subject);
        setLoad({ kind: "loaded", dossier: outcome.value.dossier });
      } else {
        setLoad({ kind: outcome.kind === "notFound" ? "notFound" : "unavailable" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [number]);

  const dossier = load.kind === "loaded" ? load.dossier : null;
  const editable = dossier !== null && isEditable(dossier.status);

  // Focus initial sur « Objet », à l'affichage de la fiche (comme `focus="subject"`).
  const shown = dossier !== null;
  useEffect(() => {
    if (shown) subjectRef.current?.focus();
  }, [shown]);

  const save = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      const outcome = await saveDossier(number, applicant, subject);
      if (outcome.kind === "ok") {
        // Enregistré : la fiche est relue, sans message, focus sur « Objet ».
        setErrors([]);
        setApplicant(outcome.value.dossier.applicant);
        setSubject(outcome.value.dossier.subject);
        setLoad({ kind: "loaded", dossier: outcome.value.dossier });
      } else if (outcome.kind === "invalid") {
        // Saisie refusée : la fiche garde la saisie, seul le statut est relu.
        setErrors(outcome.errors);
        if (outcome.dossier) setLoad({ kind: "loaded", dossier: outcome.dossier });
      } else if (outcome.kind === "notFound") {
        setLoad({ kind: "notFound" });
      } else if (outcome.kind === "refused") {
        setErrors([REFUSED]);
        const fresh = await readDossier(number);
        if (fresh.kind === "ok") setLoad({ kind: "loaded", dossier: fresh.value.dossier });
      } else {
        setErrors([UNAVAILABLE]);
      }
      subjectRef.current?.focus();
    } finally {
      saving.current = false;
    }
  }, [number, applicant, subject]);

  // Ctrl+S : enregistre la fiche si elle est modifiable ; dans tous les cas
  // le navigateur n'ouvre pas sa boîte « Enregistrer sous ». Ce gestionnaire
  // disparaît avec l'écran : ailleurs, Ctrl+S reste celui du navigateur.
  const latest = useRef({ editable, save });
  latest.current = { editable, save };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey && (event.keyCode === 83 || event.key.toLowerCase() === "s")) {
        event.preventDefault();
        if (latest.current.editable) void latest.current.save();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    void save();
  }

  if (load.kind === "loading") return <Page title="Fiche dossier">{null}</Page>;
  if (load.kind !== "loaded") {
    return (
      <Page title="Fiche dossier">
        <tr>
          <td>
            <p role="alert">{load.kind === "notFound" ? "Dossier introuvable." : UNAVAILABLE}</p>
          </td>
        </tr>
      </Page>
    );
  }
  const current = load.dossier;
  return (
    <Page title="Fiche dossier">
      <tr>
        <td>
          <ErrorList errors={errors} />
          <form action="/enregistrer.do" method="post" name="dossierForm" onSubmit={submit}>
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>Numéro</td>
                  <td>{current.number}</td>
                </tr>
                <tr>
                  <td>Statut</td>
                  <td>{STATUS_LABELS[current.status]}</td>
                </tr>
                <tr>
                  <td>Déposé le</td>
                  <td>{formatDate(current.filedOn)}</td>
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
                      size={50}
                      tabIndex={2}
                      readOnly={isApplicantLocked(current.status)}
                      value={applicant}
                      onChange={(event) => setApplicant(event.target.value)}
                    />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="subject">Objet</label>
                  </td>
                  <td>
                    <input
                      type="text"
                      name="subject"
                      id="subject"
                      size={80}
                      tabIndex={1}
                      ref={subjectRef}
                      readOnly={isSubjectLocked(current.status)}
                      value={subject}
                      onChange={(event) => setSubject(event.target.value)}
                    />
                  </td>
                </tr>
                {editable && (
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
          {current.status !== "BROUILLON" && (
            <p>
              <Link to={`/remise.do?number=${encodeURIComponent(current.number)}`}>Remise</Link>
            </p>
          )}
        </td>
      </tr>
    </Page>
  );
}
