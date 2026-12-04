import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DossierView } from '../shared/dossier.js';
import { readDossier, saveDossier } from './api';
import { Link, useNavigation } from './router';
import { ErrorScreen, Errors, Screen } from './Screen';

type Load =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'failed'; status: number; message: string };

/** Touche S de `keyCode` 83, comme dans l'application actuelle. */
function isCtrlS(event: KeyboardEvent): boolean {
  return event.ctrlKey && (event.keyCode === 83 || event.key === 's' || event.key === 'S');
}

/**
 * Écran 2 : fiche du dossier `?number=`. Le statut verrouille les champs ;
 * « Enregistrer » et Ctrl+S n'existent que si un champ reste modifiable.
 * L'ordre de tabulation est : Objet, Demandeur, Enregistrer.
 */
export function FicheScreen() {
  const { search, navigate } = useNavigation();
  const number = new URLSearchParams(search).get('number') ?? '';
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [dossier, setDossier] = useState<DossierView | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const form = useRef<HTMLFormElement>(null);
  const subjectField = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const editable = useRef(false);
  editable.current = dossier?.editable === true;

  useEffect(() => {
    const controller = new AbortController();
    readDossier(number, controller.signal)
      .then((outcome) => {
        if (outcome.kind === 'ok') {
          setDossier(outcome.body.dossier);
          setApplicant(outcome.body.dossier.applicant);
          setSubject(outcome.body.dossier.subject);
          setLoad({ kind: 'ready' });
        } else if (outcome.kind === 'failed') {
          setLoad({ kind: 'failed', status: outcome.status, message: outcome.message });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
    // L'écran est recréé à chaque navigation : ceci ne s'exécute qu'une fois.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus initial sur « Objet », même verrouillé.
  const ready = load.kind === 'ready';
  useEffect(() => {
    if (ready) {
      subjectField.current?.focus();
    }
  }, [ready]);

  // Ctrl+S enregistre quand la fiche est modifiable ; dans tous les cas il
  // n'ouvre pas la boîte « Enregistrer sous » du navigateur.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isCtrlS(event)) {
        return;
      }
      event.preventDefault();
      if (editable.current) {
        form.current?.requestSubmit();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving.current) {
      return;
    }
    saving.current = true;
    try {
      const outcome = await saveDossier(number, { applicant, subject });
      if (outcome.kind === 'ok') {
        navigate(`/fiche.do?number=${encodeURIComponent(number)}`);
      } else if (outcome.kind === 'invalid') {
        // La fiche garde la saisie ; seul le statut est relu.
        setErrors(outcome.body.errors);
        if (outcome.body.dossier) {
          setDossier(outcome.body.dossier);
        }
        subjectField.current?.focus();
      } else {
        setLoad({ kind: 'failed', status: outcome.status, message: outcome.message });
      }
    } finally {
      saving.current = false;
    }
  };

  if (load.kind === 'failed') {
    return <ErrorScreen status={load.status} message={load.message} />;
  }
  if (load.kind === 'loading' || dossier === null) {
    return <Screen title="Fiche dossier" />;
  }

  return (
    <Screen title="Fiche dossier">
      <Errors messages={errors} />
      <form name="dossierForm" method="post" ref={form} onSubmit={onSubmit}>
        <input type="hidden" name="number" value={number} />
        <table className="fields">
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
                  readOnly={dossier.applicantLocked}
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
                  ref={subjectField}
                  readOnly={dossier.subjectLocked}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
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
          <Link to={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</Link>
        </p>
      )}
    </Screen>
  );
}
