import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierView } from '../../server/types';
import { ApiError, ValidationError, readDossier, saveDossier } from '../api';
import { ErrorPage, Errors, Page } from '../components';
import { Link, navigate } from '../router';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; view: DossierView }
  | { kind: 'error'; error: ApiError };

const asApiError = (error: unknown) => (error instanceof ApiError ? error : new ApiError(500, ''));

/** Écran 2 : fiche du dossier `number`. */
export function FicheScreen({ number }: { number: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const editable = state.kind === 'ready' && state.view.editable;
  const editableRef = useRef(false);
  editableRef.current = editable;

  useEffect(() => {
    let current = true;
    readDossier(number).then(
      (view) => {
        if (!current) return;
        setApplicant(view.applicant);
        setSubject(view.subject);
        setState({ kind: 'ready', view });
      },
      (error: unknown) => current && setState({ kind: 'error', error: asApiError(error) }),
    );
    return () => {
      current = false;
    };
  }, [number]);

  // Le champ « Objet » prend le focus quand la fiche s'affiche.
  const ready = state.kind === 'ready';
  useEffect(() => {
    if (ready) subjectRef.current?.focus();
  }, [ready]);

  // Ctrl+S enregistre quand la fiche est modifiable, et dans tous les cas
  // n'ouvre jamais la boîte « Enregistrer la page » du navigateur.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && (event.keyCode === 83 || event.key?.toLowerCase() === 's')) {
        event.preventDefault();
        if (editableRef.current) formRef.current?.requestSubmit();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  if (state.kind === 'error') return <ErrorPage error={state.error} />;
  if (state.kind === 'loading') return null;
  const view = state.view;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    try {
      const saved = await saveDossier(view.number, { applicant, subject });
      // Comme la redirection du legacy : la fiche est relue.
      navigate(`/fiche.do?number=${encodeURIComponent(saved.number)}`, { replace: true });
    } catch (error) {
      if (error instanceof ValidationError) {
        // La saisie reste affichée ; seul le statut est relu.
        setErrors(error.failure.errors);
        if (error.failure.dossier) setState({ kind: 'ready', view: error.failure.dossier });
        subjectRef.current?.focus();
      } else {
        setState({ kind: 'error', error: asApiError(error) });
      }
    } finally {
      saving.current = false;
    }
  };

  return (
    <Page title="Fiche dossier">
      <Errors messages={errors} />
      <form name="dossierForm" method="post" action="/enregistrer.do" ref={formRef} onSubmit={onSubmit}>
        <input type="hidden" name="number" value={view.number} />
        <table className="form">
          <tbody>
            <tr>
              <td>Numéro</td>
              <td>{view.number}</td>
            </tr>
            <tr>
              <td>Statut</td>
              <td>{view.statusLabel}</td>
            </tr>
            <tr>
              <td>Déposé le</td>
              <td>{view.filedOn}</td>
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
                  readOnly={view.applicantLocked}
                  value={applicant}
                  onChange={(e) => setApplicant(e.target.value)}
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
                  readOnly={view.subjectLocked}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  ref={subjectRef}
                />
              </td>
            </tr>
            {view.editable ? (
              <tr>
                <td>&nbsp;</td>
                <td>
                  <input type="submit" value="Enregistrer" tabIndex={3} />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </form>
      {view.submissionLinked ? (
        <p>
          <Link to={`/remise.do?number=${encodeURIComponent(view.number)}`}>Remise</Link>
        </p>
      ) : null}
    </Page>
  );
}
