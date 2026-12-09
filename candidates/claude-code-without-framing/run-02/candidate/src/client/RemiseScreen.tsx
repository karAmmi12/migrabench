import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, readDossier, submitDossier } from './api';
import { ErrorScreen, Screen } from './components';
import { useRouter } from './router';
import type { DossierView } from '../shared/types';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; view: DossierView }
  | { kind: 'failed'; status: number; message: string };

/** Écran 3 : remise du dossier ?number=, récapitulatif en lecture seule. */
export function RemiseScreen({ number }: { number: string }) {
  const { navigate } = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    readDossier(number).then(
      (view) => current && setState({ kind: 'ready', view }),
      (error: unknown) => {
        if (!current) return;
        setState(
          error instanceof ApiError
            ? { kind: 'failed', status: error.status, message: error.message }
            : { kind: 'failed', status: 0, message: '' },
        );
      },
    );
    return () => {
      current = false;
    };
  }, [number]);

  if (state.kind === 'failed') {
    return <ErrorScreen status={state.status} message={state.message} />;
  }
  if (state.kind === 'loading') {
    return <Screen title="Remise du dossier" />;
  }
  const { view } = state;

  // Sans confirmation, comme l'écran d'origine, puis retour sur l'écran de remise.
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) {
      return;
    }
    submitting.current = true;
    try {
      await submitDossier(view.number);
      navigate(`/remise.do?number=${encodeURIComponent(view.number)}`);
    } catch (error) {
      setState(
        error instanceof ApiError
          ? { kind: 'failed', status: error.status, message: error.message }
          : { kind: 'failed', status: 0, message: '' },
      );
    } finally {
      submitting.current = false;
    }
  };

  return (
    <Screen title="Remise du dossier">
      <table className="fields">
        <tbody>
          <tr>
            <td>Numéro</td>
            <td>{view.number}</td>
          </tr>
          <tr>
            <td>Demandeur</td>
            <td>{view.applicant}</td>
          </tr>
          <tr>
            <td>Objet</td>
            <td>{view.subject}</td>
          </tr>
          <tr>
            <td>Statut</td>
            <td>{view.statusLabel}</td>
          </tr>
          <tr>
            <td>Déposé le</td>
            <td>{view.filedOn}</td>
          </tr>
        </tbody>
      </table>
      {view.status === 'EN_INSTRUCTION' &&
        (view.canSubmit ? (
          <form action="/remise.do" method="post" onSubmit={onSubmit}>
            <input type="submit" value="Remettre" />
          </form>
        ) : (
          <p>Remise réservée aux instructeurs</p>
        ))}
      {view.status === 'REMIS' && (
        <>
          <p>Dossier remis le {view.submittedOn}</p>
          <p>
            {/* Relayé par la couche serveur : le jeton d'archivage ne passe jamais par le navigateur. */}
            <a href={`/accuse-de-remise?numero=${encodeURIComponent(view.number)}`}>
              Accusé de remise
            </a>
          </p>
        </>
      )}
      {view.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
    </Screen>
  );
}
