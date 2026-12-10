import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierView, Role } from '../../shared/types.js';
import { ApiFailure, readDossier, saveDossier } from '../api.js';
import { ErrorList, ErrorView, Frame } from '../components/Frame.js';
import { Link, navigate } from '../router.js';

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; error: ApiFailure }
  | { kind: 'ready'; dossier: DossierView; role: Role; errors: string[]; attempt: number };

const CTRL_S = 83;

/** Écran 2 : fiche dossier, avec enregistrement par le bouton ou Ctrl+S. */
export function SheetPage({ number }: { number: string | null }) {
  const [state, setState] = useState<State>(
    number === null ? { kind: 'failed', error: new ApiFailure(404, 'Ce dossier n’existe pas.') } : { kind: 'loading' },
  );
  const applicantRef = useRef<HTMLInputElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (number === null) return;
    const abort = new AbortController();
    readDossier(number, abort.signal).then(
      ({ dossier, role }) => setState({ kind: 'ready', dossier, role, errors: [], attempt: 0 }),
      (error: unknown) => {
        if ((error as Error).name !== 'AbortError') setState({ kind: 'failed', error: error as ApiFailure });
      },
    );
    return () => abort.abort();
  }, [number]);

  const save = useCallback(async () => {
    if (number === null || saving.current || !applicantRef.current || !subjectRef.current) return;
    saving.current = true;
    try {
      const result = await saveDossier(number, {
        applicant: applicantRef.current.value,
        subject: subjectRef.current.value,
      });
      if (result.saved) {
        // Comme la redirection de l'écran actuel : la fiche est relue.
        navigate(`/fiche.do?number=${encodeURIComponent(number)}`);
      } else {
        // Saisie refusée : la fiche garde la saisie, seul le dossier est relu.
        setState((previous) =>
          previous.kind === 'ready'
            ? { ...previous, dossier: result.dossier, errors: result.errors, attempt: previous.attempt + 1 }
            : previous,
        );
      }
    } catch (error) {
      setState({ kind: 'failed', error: error as ApiFailure });
    } finally {
      saving.current = false;
    }
  }, [number]);

  const editable = state.kind === 'ready' && state.dossier.editable;

  // Ctrl+S : toujours capté, pour que le navigateur n'ouvre pas « Enregistrer
  // sous » ; la fiche n'est enregistrée que si elle est modifiable.
  const latest = useRef({ editable, save });
  latest.current = { editable, save };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.keyCode === CTRL_S) {
        event.preventDefault();
        if (latest.current.editable) void latest.current.save();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Le curseur est mis sur « Objet » à l'ouverture et au retour d'une saisie refusée.
  const attempt = state.kind === 'ready' ? state.attempt : -1;
  useEffect(() => {
    if (attempt >= 0) subjectRef.current?.focus();
  }, [attempt]);

  if (state.kind === 'failed') return <ErrorView status={state.error.status} message={state.error.message} />;
  if (state.kind === 'loading') return <Frame title="Fiche dossier" />;

  const { dossier, errors } = state;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (dossier.editable) void save();
  };

  return (
    <Frame title="Fiche dossier">
      <ErrorList errors={errors} />
      <form action="/enregistrer.do" method="post" onSubmit={submit}>
        <table>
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
                <input
                  type="text"
                  name="applicant"
                  id="applicant"
                  size={50}
                  tabIndex={2}
                  ref={applicantRef}
                  defaultValue={dossier.applicant}
                  readOnly={dossier.applicantLocked}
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
                  defaultValue={dossier.subject}
                  readOnly={dossier.subjectLocked}
                />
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
          <Link href={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</Link>
        </p>
      )}
    </Frame>
  );
}
