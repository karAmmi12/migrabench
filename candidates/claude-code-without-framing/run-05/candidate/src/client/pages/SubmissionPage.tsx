import { useEffect, useState, type FormEvent } from 'react';
import type { DossierView, Role } from '../../shared/types.js';
import { ApiFailure, readDossier, submitDossier } from '../api.js';
import { ErrorView, Frame } from '../components/Frame.js';
import { navigate } from '../router.js';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; error: ApiFailure }
  | { kind: 'ready'; dossier: DossierView; role: Role };

/** Écran 3 : remise du dossier, récapitulatif en lecture seule. */
export function SubmissionPage({ number }: { number: string | null }) {
  const [state, setState] = useState<State>(
    number === null ? { kind: 'failed', error: new ApiFailure(404, 'Ce dossier n’existe pas.') } : { kind: 'loading' },
  );
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (number === null) return;
    const abort = new AbortController();
    readDossier(number, abort.signal).then(
      ({ dossier, role }) => setState({ kind: 'ready', dossier, role }),
      (error: unknown) => {
        if ((error as Error).name !== 'AbortError') setState({ kind: 'failed', error: error as ApiFailure });
      },
    );
    return () => abort.abort();
  }, [number]);

  if (state.kind === 'failed') return <ErrorView status={state.error.status} message={state.error.message} />;
  if (state.kind === 'loading') return <Frame title="Remise du dossier" />;

  const { dossier, role } = state;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      // Sans confirmation, comme l'écran actuel ; puis retour sur l'écran.
      await submitDossier(dossier.number);
      navigate(`/remise.do?number=${encodeURIComponent(dossier.number)}`);
    } catch (error) {
      setState({ kind: 'failed', error: error as ApiFailure });
    }
  };

  return (
    <Frame title="Remise du dossier">
      <table>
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
      <div className="action">
        {dossier.status === 'EN_INSTRUCTION' &&
          (role === 'instructeur' ? (
            <form action="/remettre.do" method="post" onSubmit={submit}>
              <input type="submit" value="Remettre" disabled={pending} />
            </form>
          ) : (
            <p>Remise réservée aux instructeurs</p>
          ))}
        {dossier.status === 'REMIS' && (
          <>
            <p>Dossier remis le {dossier.submittedOn}</p>
            <p>
              <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
            </p>
          </>
        )}
        {dossier.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
      </div>
    </Frame>
  );
}
