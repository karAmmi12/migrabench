import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, type Dossier, type Session } from '../../shared/types.ts';
import * as api from '../api.ts';
import { Errors, Page } from '../components.tsx';
import { formatDate } from '../format.ts';
import { MissingDossier, Problem } from './Missing.tsx';

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'ready'; dossier: Dossier; session: Session };

/** Écran 3 : remise du dossier ?number=, récapitulatif en lecture seule. */
export function RemiseScreen({ number }: { number: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [errors, setErrors] = useState<string[]>([]);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api.readDossier(number, controller.signal), api.readSession(controller.signal)])
      .then(([result, session]) => {
        if (result.kind === 'missing') return setLoad({ kind: 'missing' });
        setLoad({ kind: 'ready', dossier: result.dossier, session });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ kind: 'unavailable', message: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [number]);

  if (load.kind === 'missing') return <MissingDossier />;
  if (load.kind === 'unavailable') return <Problem title="Remise du dossier" message={load.message} />;
  if (load.kind === 'loading') return null;

  const { dossier, session } = load;

  // Sans confirmation : le bouton remet le dossier, puis l'écran se recharge.
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    try {
      const result = await api.submitDossier(dossier.number);
      if (result.kind === 'submitted') {
        setLoad({ kind: 'ready', dossier: result.dossier, session });
        setErrors([]);
      } else if (result.kind === 'missing') {
        setLoad({ kind: 'missing' });
      } else {
        // Remise refusée (déjà remis ou plus en instruction) : on affiche l'état à jour.
        const fresh = await api.readDossier(dossier.number);
        if (fresh.kind === 'found') setLoad({ kind: 'ready', dossier: fresh.dossier, session });
        setErrors([result.message]);
      }
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)]);
    } finally {
      submitting.current = false;
    }
  };

  return (
    <Page title="Remise du dossier">
      <tr>
        <td>
          <Errors messages={errors} />
          {/* Récapitulatif en lecture seule. */}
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
          {dossier.status === 'EN_INSTRUCTION' &&
            (session.role === 'instructeur' ? (
              <form name="dossierForm" method="post" onSubmit={submit}>
                <input type="hidden" name="number" value={dossier.number} />
                <input type="submit" value="Remettre" />
              </form>
            ) : (
              <p>Remise réservée aux instructeurs</p>
            ))}
          {dossier.status === 'REMIS' && (
            <>
              <p>Dossier remis le {formatDate(dossier.submittedOn)}</p>
              <p>
                {/* Lien ordinaire vers la couche serveur : le jeton d'archivage n'est jamais dans la page. */}
                <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
              </p>
            </>
          )}
          {dossier.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
        </td>
      </tr>
    </Page>
  );
}
