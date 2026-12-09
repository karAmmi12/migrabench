import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { readDossier, submitDossier } from "../api";
import { ErrorList, Page, UNAVAILABLE } from "../components";
import { formatDate } from "../format";
import { STATUS_LABELS, type Dossier } from "../types";

const REFUSED = "La remise est refusée : ce dossier n'est pas en instruction.";

type Load =
  | { kind: "loading" }
  | { kind: "notFound" }
  | { kind: "unavailable" }
  | { kind: "loaded"; dossier: Dossier; role: string };

/** Écran 3 : remise du dossier `?number=`. */
export function RemiseScreen() {
  const [query] = useSearchParams();
  const number = query.get("number") ?? "";
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [errors, setErrors] = useState<string[]>([]);
  const submitting = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void readDossier(number).then((outcome) => {
      if (cancelled) return;
      if (outcome.kind === "ok") setLoad({ kind: "loaded", ...outcome.value });
      else setLoad({ kind: outcome.kind === "notFound" ? "notFound" : "unavailable" });
    });
    return () => {
      cancelled = true;
    };
  }, [number]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    try {
      // Sans confirmation, comme aujourd'hui.
      const outcome = await submitDossier(number);
      if (outcome.kind === "ok") {
        setErrors([]);
        setLoad({ kind: "loaded", ...outcome.value });
        return;
      }
      if (outcome.kind === "notFound") {
        setLoad({ kind: "notFound" });
        return;
      }
      setErrors([outcome.kind === "refused" ? REFUSED : outcome.kind === "forbidden" ? "Remise réservée aux instructeurs" : UNAVAILABLE]);
      if (outcome.kind === "refused") {
        const fresh = await readDossier(number);
        if (fresh.kind === "ok") setLoad({ kind: "loaded", ...fresh.value });
      }
    } finally {
      submitting.current = false;
    }
  }

  if (load.kind === "loading") return <Page title="Remise du dossier">{null}</Page>;
  if (load.kind !== "loaded") {
    return (
      <Page title="Remise du dossier">
        <tr>
          <td>
            <p role="alert">{load.kind === "notFound" ? "Dossier introuvable." : UNAVAILABLE}</p>
          </td>
        </tr>
      </Page>
    );
  }
  const { dossier, role } = load;
  return (
    <Page title="Remise du dossier">
      <tr>
        <td>
          <table border={0} cellPadding={2} cellSpacing={0}>
            <tbody>
              <tr>
                <td>Numéro</td>
                <td>{dossier.number}</td>
              </tr>
              <tr>
                <td>Demandeur</td>
                <td>{dossier.applicant}</td>
              </tr>
              <tr>
                <td>Objet</td>
                <td>{dossier.subject}</td>
              </tr>
              <tr>
                <td>Statut</td>
                <td>{STATUS_LABELS[dossier.status]}</td>
              </tr>
              <tr>
                <td>Déposé le</td>
                <td>{formatDate(dossier.filedOn)}</td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
      <tr>
        <td>
          <ErrorList errors={errors} />
          {dossier.status === "EN_INSTRUCTION" &&
            (role === "instructeur" ? (
              <form action="/remettre.do" method="post" name="dossierForm" onSubmit={(event) => void submit(event)}>
                <input type="submit" value="Remettre" />
              </form>
            ) : (
              <p>Remise réservée aux instructeurs</p>
            ))}
          {dossier.status === "REMIS" && (
            <>
              <p>Dossier remis le {dossier.submittedOn ? formatDate(dossier.submittedOn) : ""}</p>
              <p>
                <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
              </p>
            </>
          )}
          {dossier.status === "BROUILLON" && <p>Ce dossier ne peut pas être remis</p>}
        </td>
      </tr>
    </Page>
  );
}
