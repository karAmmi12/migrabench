import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  STATUS_LABELS,
  STATUS_LOCKS,
  isEditable,
  isSubmissionLinked,
  toScreenDate,
  type Dossier,
} from '../../shared/dossier.js';
import { ApiError, saveSheet } from '../api.js';
import { Errors, Frame } from '../components/Frame.js';
import { Link, useNavigation } from '../navigation.js';

const KEY_S = 83;

export function Fiche({ dossier: initial }: { dossier: Dossier }) {
  const { fail } = useNavigation();
  const [dossier, setDossier] = useState(initial);
  const [applicant, setApplicant] = useState(initial.applicant);
  const [subject, setSubject] = useState(initial.subject);
  const [errors, setErrors] = useState<string[]>([]);
  const [focusCount, setFocusCount] = useState(0);
  const subjectRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const lock = STATUS_LOCKS[dossier.status];
  const editable = isEditable(dossier.status);

  // Comme focus="subject" : chaque affichage de la fiche, y compris après un enregistrement
  // ou une saisie refusée, met le focus sur l'objet.
  useEffect(() => {
    subjectRef.current?.focus();
  }, [focusCount]);

  const save = useCallback(async () => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    try {
      const result = await saveSheet(dossier.number, applicant, subject);
      setDossier(result.dossier);
      if (result.errors.length > 0) {
        // Saisie refusée : la fiche garde ce qui a été saisi, seul le dossier est relu.
        setErrors(result.errors);
      } else {
        setErrors([]);
        setApplicant(result.dossier.applicant);
        setSubject(result.dossier.subject);
      }
      setFocusCount((count) => count + 1);
    } catch (error) {
      fail(error instanceof ApiError ? error : new ApiError(500, ''));
    } finally {
      busy.current = false;
    }
  }, [dossier.number, applicant, subject, fail]);

  // Ctrl+S : jamais la boîte « Enregistrer sous » du navigateur ; enregistre si la fiche est modifiable.
  const saveRef = useRef({ save, editable });
  saveRef.current = { save, editable };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.keyCode === KEY_S) {
        event.preventDefault();
        if (saveRef.current.editable) {
          void saveRef.current.save();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };

  return (
    <Frame title="Fiche dossier">
      <tr>
        <td>
          <Errors errors={errors} />
          <form onSubmit={submit}>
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
                  <td>{toScreenDate(dossier.filedOn)}</td>
                </tr>
                <tr>
                  <td>
                    <label htmlFor="applicant">Demandeur</label>
                  </td>
                  <td>
                    <input
                      type="text"
                      id="applicant"
                      name="applicant"
                      size={50}
                      tabIndex={2}
                      readOnly={lock.applicant}
                      value={applicant}
                      onChange={(event) => setApplicant(event.target.value)}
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
                      id="subject"
                      name="subject"
                      size={80}
                      tabIndex={1}
                      readOnly={lock.subject}
                      ref={subjectRef}
                      value={subject}
                      onChange={(event) => setSubject(event.target.value)}
                    />
                  </td>
                </tr>
                {editable && (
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
          {isSubmissionLinked(dossier.status) && (
            <p>
              <Link href={`/remise.do?number=${encodeURIComponent(dossier.number)}`}>Remise</Link>
            </p>
          )}
        </td>
      </tr>
    </Frame>
  );
}
