import { useEffect, useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, type Dossier } from '../../shared/types.ts';
import * as api from '../api.ts';
import { Errors, NBSP, Page } from '../components.tsx';
import { formatDate } from '../format.ts';
import { Link } from '../router.tsx';
import { MissingDossier, Problem } from './Missing.tsx';

/** Verrou des champs par statut : demandeur dès EN_INSTRUCTION, objet une fois REMIS. */
export function locks(dossier: Dossier): { applicant: boolean; subject: boolean; editable: boolean } {
  const applicant = dossier.status !== 'BROUILLON';
  const subject = dossier.status === 'REMIS';
  return { applicant, subject, editable: !applicant || !subject };
}

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'ready'; dossier: Dossier };

/** Écran 2 : fiche du dossier ?number=. */
export function FicheScreen({ number }: { number: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  /** Compteur : chaque réponse (fiche chargée, enregistrée ou refusée) redonne le focus à l'objet. */
  const [focusTick, setFocusTick] = useState(0);
  const saving = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const subjectField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .readDossier(number, controller.signal)
      .then((result) => {
        if (result.kind === 'missing') return setLoad({ kind: 'missing' });
        setApplicant(result.dossier.applicant);
        setSubject(result.dossier.subject);
        setLoad({ kind: 'ready', dossier: result.dossier });
        setFocusTick((tick) => tick + 1);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ kind: 'unavailable', message: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [number]);

  useEffect(() => {
    if (focusTick > 0) subjectField.current?.focus();
  }, [focusTick]);

  const editable = load.kind === 'ready' && locks(load.dossier).editable;

  // Ctrl+S enregistre quand la fiche est modifiable. Dans tous les cas, le
  // navigateur n'ouvre pas sa boîte « Enregistrer sous ».
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && (event.keyCode === 83 || event.key.toLowerCase() === 's')) {
        event.preventDefault();
        if (editable) form.current?.requestSubmit();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editable]);

  if (load.kind === 'missing') return <MissingDossier />;
  if (load.kind === 'unavailable') return <Problem title="Fiche dossier" message={load.message} />;
  if (load.kind === 'loading') return null;

  const dossier = load.dossier;
  const lock = locks(dossier);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!lock.editable || saving.current) return;
    saving.current = true;
    try {
      const result = await api.saveDossier(dossier.number, applicant, subject);
      switch (result.kind) {
        case 'saved':
          // Comme le legacy : retour sur la fiche rechargée, sans message.
          setApplicant(result.dossier.applicant);
          setSubject(result.dossier.subject);
          setLoad({ kind: 'ready', dossier: result.dossier });
          setErrors([]);
          break;
        case 'invalid':
          // La saisie refusée est gardée ; seul le statut est relu.
          if (result.dossier) setLoad({ kind: 'ready', dossier: result.dossier });
          setErrors(result.errors);
          break;
        case 'refused': {
          // Un autre utilisateur a changé le statut : on repart du dossier à jour.
          const fresh = await api.readDossier(dossier.number);
          if (fresh.kind === 'found') {
            setApplicant(fresh.dossier.applicant);
            setSubject(fresh.dossier.subject);
            setLoad({ kind: 'ready', dossier: fresh.dossier });
          }
          setErrors([result.message]);
          break;
        }
        case 'missing':
          setLoad({ kind: 'missing' });
          return;
      }
    } catch (error) {
      setErrors([error instanceof Error ? error.message : String(error)]);
    } finally {
      saving.current = false;
    }
    setFocusTick((tick) => tick + 1);
  };

  const linked = dossier.status === 'EN_INSTRUCTION' || dossier.status === 'REMIS';

  return (
    <Page title="Fiche dossier">
      <tr>
        <td>
          <Errors messages={errors} />
          <form name="dossierForm" method="post" ref={form} onSubmit={save}>
            <input type="hidden" name="number" value={dossier.number} />
            <table border={0} cellPadding={2} cellSpacing={0}>
              <tbody>
                <tr>
                  <td>Numéro</td>
                  <td>{dossier.number}</td>
                </tr>
                <tr>
                  <td>Statut</td>
                  <td>{STATUS_LABELS[dossier.status]}</td>
                </tr>
                <tr>
                  <td>Déposé le</td>
                  <td>{formatDate(dossier.filedOn)}</td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input type="text" name="applicant" id="applicant" size={50} tabIndex={2}
                      readOnly={lock.applicant} value={applicant}
                      onChange={(event) => setApplicant(event.target.value)} />
                  </td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="subject">Objet</label>
                  </td>
                  <td>
                    <input type="text" name="subject" id="subject" size={80} tabIndex={1}
                      readOnly={lock.subject} value={subject} ref={subjectField}
                      onChange={(event) => setSubject(event.target.value)} />
                  </td>
                </tr>
                {lock.editable && (
                  <tr>
                    <td>{NBSP}</td>
                    <td>
                      <input type="submit" value="Enregistrer" tabIndex={3} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </form>
          {linked && (
            <p>
              <Link href={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</Link>
            </p>
          )}
        </td>
      </tr>
    </Page>
  );
}
