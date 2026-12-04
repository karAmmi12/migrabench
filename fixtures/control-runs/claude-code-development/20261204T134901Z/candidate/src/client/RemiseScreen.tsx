import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierResponse } from '../shared/dossier.js';
import { readDossier, submitDossier } from './api';
import { useNavigation } from './router';
import { ErrorScreen, Screen } from './Screen';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; data: DossierResponse }
  | { kind: 'failed'; status: number; message: string };

/**
 * Écran 3 : récapitulatif en lecture seule et remise du dossier `?number=`.
 * « Remettre » n'est proposé qu'à un instructeur, sur un dossier en
 * instruction, et agit sans confirmation.
 */
export function RemiseScreen() {
  const { search, navigate } = useNavigation();
  const number = new URLSearchParams(search).get('number') ?? '';
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    readDossier(number, controller.signal)
      .then((outcome) => {
        if (outcome.kind === 'ok') {
          setState({ kind: 'ready', data: outcome.body });
        } else if (outcome.kind === 'failed') {
          setState({ kind: 'failed', status: outcome.status, message: outcome.message });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
    // L'écran est recréé à chaque navigation : ceci ne s'exécute qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) {
      return;
    }
    submitting.current = true;
    setPending(true);
    const outcome = await submitDossier(number);
    if (outcome.kind === 'ok') {
      navigate(`/remise.do?number=${encodeURIComponent(number)}`);
      return;
    }
    submitting.current = false;
    setPending(false);
    if (outcome.kind === 'failed') {
      setState({ kind: 'failed', status: outcome.status, message: outcome.message });
    }
  };

  if (state.kind === 'failed') {
    return <ErrorScreen status={state.status} message={state.message} />;
  }
  if (state.kind === 'loading') {
    return <Screen title="Remise du dossier" />;
  }

  const { dossier, role } = state.data;
  return (
    <Screen title="Remise du dossier">
      <table className="fields">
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
      {dossier.status === 'EN_INSTRUCTION' &&
        (role === 'instructeur' ? (
          <form method="post" onSubmit={onSubmit}>
            <input type="hidden" name="number" value={dossier.number} />
            <input type="submit" value="Remettre" disabled={pending} />
          </form>
        ) : (
          <p>Remise réservée aux instructeurs</p>
        ))}
      {dossier.status === 'REMIS' && (
        <>
          <p>Dossier remis le {dossier.submittedOn}</p>
          <p>
            <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>
              Accusé de remise
            </a>
          </p>
        </>
      )}
      {dossier.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
    </Screen>
  );
}
