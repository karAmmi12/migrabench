import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierView } from '../../server/types';
import { ApiError, readDossier, submitDossier } from '../api';
import { ErrorPage, Page } from '../components';
import { navigate } from '../router';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; view: DossierView }
  | { kind: 'error'; error: ApiError };

const asApiError = (error: unknown) => (error instanceof ApiError ? error : new ApiError(500, ''));

/** Écran 3 : récapitulatif du dossier `number` et remise. */
export function RemiseScreen({ number }: { number: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    readDossier(number).then(
      (view) => current && setState({ kind: 'ready', view }),
      (error: unknown) => current && setState({ kind: 'error', error: asApiError(error) }),
    );
    return () => {
      current = false;
    };
  }, [number]);

  if (state.kind === 'error') return <ErrorPage error={state.error} />;
  if (state.kind === 'loading') return null;
  const view = state.view;

  // Pas de confirmation : le bouton remet le dossier, puis l'écran est relu.
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    try {
      await submitDossier(view.number);
      navigate(`/remise.do?number=${encodeURIComponent(view.number)}`, { replace: true });
    } catch (error) {
      setState({ kind: 'error', error: asApiError(error) });
    } finally {
      submitting.current = false;
    }
  };

  return (
    <Page title="Remise du dossier">
      <table className="form">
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
      <div>
        {view.status === 'EN_INSTRUCTION' ? (
          view.canSubmit ? (
            <form name="dossierForm" method="post" action="/remettre.do" onSubmit={onSubmit}>
              <input type="hidden" name="number" value={view.number} />
              <input type="submit" value="Remettre" />
            </form>
          ) : (
            <p>Remise réservée aux instructeurs</p>
          )
        ) : null}
        {view.status === 'REMIS' ? (
          <>
            <p>Dossier remis le {view.submittedOn}</p>
            <p>
              <a href={`/accuse-de-remise?numero=${encodeURIComponent(view.number)}`}>Accusé de remise</a>
            </p>
          </>
        ) : null}
        {view.status === 'BROUILLON' ? <p>Ce dossier ne peut pas être remis</p> : null}
      </div>
    </Page>
  );
}
