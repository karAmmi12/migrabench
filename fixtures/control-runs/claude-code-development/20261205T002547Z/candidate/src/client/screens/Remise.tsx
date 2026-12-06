import { useRef, useState, type FormEvent } from 'react';
import { STATUS_LABELS, toScreenDate, type Dossier } from '../../shared/dossier.js';
import { ApiError, submitDossier } from '../api.js';
import { Frame } from '../components/Frame.js';
import { useNavigation } from '../navigation.js';

export function Remise({ dossier: initial, canSubmit }: { dossier: Dossier; canSubmit: boolean }) {
  const { fail } = useNavigation();
  const [dossier, setDossier] = useState(initial);
  const busy = useRef(false);

  // Bouton « Remettre » : sans confirmation, puis retour sur l'écran de remise.
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current) {
      return;
    }
    busy.current = true;
    try {
      setDossier(await submitDossier(dossier.number));
    } catch (error) {
      fail(error instanceof ApiError ? error : new ApiError(500, ''));
    } finally {
      busy.current = false;
    }
  };

  return (
    <Frame title="Remise du dossier">
      <tr>
        <td>
          <table border={0} cellPadding={2} cellSpacing={0}>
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
                <td>{STATUS_LABELS[dossier.status]}</td>
              </tr>
              <tr>
                <td>Déposé le</td>
                <td>{toScreenDate(dossier.filedOn)}</td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
      <tr>
        <td>
          {dossier.status === 'EN_INSTRUCTION' &&
            (canSubmit ? (
              <form onSubmit={submit}>
                <input type="submit" value="Remettre" />
              </form>
            ) : (
              <p>Remise réservée aux instructeurs</p>
            ))}
          {dossier.status === 'REMIS' && (
            <>
              <p>Dossier remis le {dossier.submittedOn ? toScreenDate(dossier.submittedOn) : ''}</p>
              <p>
                <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
              </p>
            </>
          )}
          {dossier.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
        </td>
      </tr>
    </Frame>
  );
}
