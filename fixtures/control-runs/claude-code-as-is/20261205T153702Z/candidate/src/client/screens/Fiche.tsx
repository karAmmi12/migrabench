import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { DossierResponse, DossierView, SaveResponse } from '../../shared/types';
import { api } from '../api';
import { Link, navigate } from '../router';
import { ErrorList, MESSAGE, Screen } from '../ui';

type Phase = 'loading' | 'ready' | 'notfound' | 'unavailable';

/** Ctrl+S, comme le legacy : keyCode 83 avec Ctrl, sans regarder Maj ni Alt. */
function isSaveShortcut(event: KeyboardEvent): boolean {
  return event.ctrlKey && event.keyCode === 83;
}

/** Écran 2 : fiche du dossier `number`. */
export function Fiche({ number }: { number: string }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [view, setView] = useState<DossierView | null>(null);
  const [applicant, setApplicant] = useState('');
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [focusTick, setFocusTick] = useState(0);
  const busy = useRef(false);
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .read(number, controller.signal)
      .then(({ status, data }) => {
        if (status === 200) {
          const { dossier } = data as DossierResponse;
          setView(dossier);
          setApplicant(dossier.applicant);
          setSubject(dossier.subject);
          setPhase('ready');
        } else {
          setPhase(status === 404 ? 'notfound' : 'unavailable');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPhase('unavailable');
      });
    return () => controller.abort();
  }, [number]);

  // Le curseur est dans « Objet » à l'ouverture et après chaque saisie refusée.
  useEffect(() => {
    if (phase === 'ready') subjectRef.current?.focus();
  }, [phase, focusTick]);

  const save = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { status, data } = await api.save(number, { applicant, subject });
      if (status === 200) {
        // Comme la redirection du legacy : la fiche est relue.
        navigate(`/fiche.do?number=${encodeURIComponent(number)}`);
      } else if (status === 422) {
        // Saisie refusée : la fiche garde ce qui a été saisi, seul le statut est relu.
        const body = data as SaveResponse;
        setErrors(body.errors);
        setView(body.dossier);
        setFocusTick((t) => t + 1);
      } else if (status === 404) {
        setPhase('notfound');
      } else if (status === 409) {
        const fresh = await api.read(number);
        if (fresh.status === 200) setView((fresh.data as DossierResponse).dossier);
        setErrors([MESSAGE.saveConflict]);
        setFocusTick((t) => t + 1);
      } else {
        setErrors([MESSAGE.unavailable]);
      }
    } catch {
      setErrors([MESSAGE.unavailable]);
    } finally {
      busy.current = false;
    }
  }, [number, applicant, subject]);

  // Ctrl+S sur toute la page : le raccourci du navigateur est toujours
  // neutralisé, l'enregistrement n'a lieu que si la fiche est modifiable.
  const latest = useRef({ save, editable: false });
  latest.current = { save, editable: view?.editable === true };
  const listening = phase === 'loading' || phase === 'ready';
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSaveShortcut(event)) return;
      event.preventDefault();
      if (latest.current.editable) void latest.current.save();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [listening]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };

  if (phase === 'notfound' || phase === 'unavailable') {
    return (
      <Screen title="Fiche dossier">
        <tr>
          <td>
            <p>{phase === 'notfound' ? MESSAGE.notFound : MESSAGE.unavailable}</p>
            <p>
              <Link href="/recherche.do">Recherche de dossiers</Link>
            </p>
          </td>
        </tr>
      </Screen>
    );
  }

  return (
    <Screen title="Fiche dossier">
      <tr>
        <td>
          {view && (
            <>
              <ErrorList errors={errors} />
              <form action="/enregistrer.do" method="post" onSubmit={submit}>
                <table border={0} cellPadding={2} cellSpacing={0}>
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
                          ref={subjectRef}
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
            </>
          )}
        </td>
      </tr>
    </Screen>
  );
}
