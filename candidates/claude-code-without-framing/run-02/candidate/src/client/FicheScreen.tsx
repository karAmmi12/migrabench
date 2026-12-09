import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, readDossier, saveDossier, ValidationError } from './api';
import { Errors, ErrorScreen, Screen, useFocusOnLoad } from './components';
import { Link, useRouter } from './router';
import type { DossierView } from '../shared/types';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; view: DossierView }
  | { kind: 'failed'; status: number; message: string };

/**
 * Écran 2 : fiche du dossier ?number=. Demandeur et objet sont modifiables
 * selon le statut ; Enregistrer ou Ctrl+S envoie la saisie.
 */
export function FicheScreen({ number }: { number: string }) {
  const { navigate } = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [refusals, setRefusals] = useState(0);
  const saving = useRef(false);
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    readDossier(number).then(
      (view) => {
        if (!current) return;
        setApplicant(view.applicant);
        setSubject(view.subject);
        setState({ kind: 'ready', view });
      },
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

  const editable = state.kind === 'ready' && state.view.editable;

  const save = useCallback(async () => {
    if (saving.current) {
      return;
    }
    saving.current = true;
    try {
      await saveDossier(number, { applicant, subject });
      // Comme l'enregistrement d'origine : retour sur la fiche rechargée, sans message.
      navigate(`/fiche.do?number=${encodeURIComponent(number)}`);
    } catch (error) {
      if (error instanceof ValidationError) {
        // La fiche garde la saisie refusée ; seul le statut est relu.
        const reread = error.failure.dossier;
        setErrors(error.failure.errors);
        setState((previous) =>
          reread ? { kind: 'ready', view: reread } : previous,
        );
        setRefusals((n) => n + 1);
      } else if (error instanceof ApiError) {
        setState({ kind: 'failed', status: error.status, message: error.message });
      } else {
        setState({ kind: 'failed', status: 0, message: '' });
      }
    } finally {
      saving.current = false;
    }
  }, [number, applicant, subject, navigate]);

  // Ctrl+S : jamais la boîte « Enregistrer sous » du navigateur ; enregistre si la fiche est modifiable.
  const saveRef = useRef(save);
  saveRef.current = save;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && (event.keyCode === 83 || event.key === 's' || event.key === 'S')) {
        event.preventDefault();
        if (editableRef.current) {
          void saveRef.current();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useFocusOnLoad(subjectRef, state.kind === 'ready', refusals);

  if (state.kind === 'failed') {
    return <ErrorScreen status={state.status} message={state.message} />;
  }
  if (state.kind === 'loading') {
    return <Screen title="Fiche dossier" />;
  }

  const { view } = state;
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (view.editable) {
      void save();
    }
  };

  return (
    <Screen title="Fiche dossier">
      <Errors messages={errors} />
      <form action="/fiche.do" method="post" onSubmit={onSubmit} noValidate>
        <table className="fields">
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
                  ref={subjectRef}
                  readOnly={view.subjectLocked}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </td>
            </tr>
            {view.editable && (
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
      {view.submissionLinked && (
        <p>
          <Link href={`/remise.do?number=${encodeURIComponent(view.number)}`}>Remise</Link>
        </p>
      )}
    </Screen>
  );
}
