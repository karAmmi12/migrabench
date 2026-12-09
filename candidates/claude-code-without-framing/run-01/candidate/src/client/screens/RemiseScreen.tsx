import { useEffect, useRef, useState, type FormEvent } from "react";
import { callApi } from "../api";
import { Screen } from "../components/Screen";
import type { DossierResponse, DossierView, Role } from "../../shared/types";
import { ErrorScreen } from "./ErrorScreen";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; dossier: DossierView; role: Role }
  | { kind: "failed"; status: number };

/** Écran 3 : récapitulatif en lecture seule et remise du dossier. */
export function RemiseScreen({ number }: { number: string }) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const submitting = useRef(false);

  useEffect(() => {
    if (number === "") {
      setLoad({ kind: "failed", status: 404 });
      return;
    }
    const controller = new AbortController();
    callApi<DossierResponse>("GET", `/api/dossiers/${encodeURIComponent(number)}`, undefined, controller.signal)
      .then(({ status, data }) => {
        if (status === 200) setLoad({ kind: "ready", dossier: data.dossier, role: data.role });
        else setLoad({ kind: "failed", status });
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") setLoad({ kind: "failed", status: 0 });
      });
    return () => controller.abort();
  }, [number]);

  if (load.kind === "failed") return <ErrorScreen status={load.status} />;
  if (load.kind === "loading") return <Screen title="Remise du dossier">{null}</Screen>;

  const { dossier, role } = load;

  // Sans confirmation, puis retour sur l'écran, relu. Un seul envoi à la fois.
  async function remettre(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    try {
      const { status, data } = await callApi<DossierResponse>(
        "POST",
        `/api/dossiers/${encodeURIComponent(number)}/remise`,
      );
      if (status === 200) setLoad({ kind: "ready", dossier: data.dossier, role: data.role });
      else setLoad({ kind: "failed", status });
    } catch {
      setLoad({ kind: "failed", status: 0 });
    } finally {
      submitting.current = false;
    }
  }

  return (
    <Screen title="Remise du dossier">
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
                <td>{dossier.statusLabel}</td>
              </tr>
              <tr>
                <td>Déposé le</td>
                <td>{dossier.filedOn}</td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
      <tr>
        <td>
          {dossier.status === "EN_INSTRUCTION" &&
            (role === "instructeur" ? (
              <form name="dossierForm" method="post" onSubmit={remettre}>
                <input type="hidden" name="number" value={dossier.number} />
                <input type="submit" value="Remettre" />
              </form>
            ) : (
              <p>Remise réservée aux instructeurs</p>
            ))}
          {dossier.status === "REMIS" && (
            <>
              <p>Dossier remis le {dossier.submittedOn}</p>
              <p>
                <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
              </p>
            </>
          )}
          {dossier.status === "BROUILLON" && <p>Ce dossier ne peut pas être remis</p>}
        </td>
      </tr>
    </Screen>
  );
}
