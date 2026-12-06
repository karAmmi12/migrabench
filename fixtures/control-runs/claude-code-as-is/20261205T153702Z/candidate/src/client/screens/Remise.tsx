import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { DossierResponse } from '../../shared/types';
import { api } from '../api';
import { Link, navigate } from '../router';
import { ErrorList, MESSAGE, Screen } from '../ui';

type State =
  | { phase: 'loading' }
  | { phase: 'ready'; data: DossierResponse }
  | { phase: 'notfound' }
  | { phase: 'unavailable' };

/** Écran 3 : récapitulatif du dossier `number` et remise. */
export function Remise({ number }: { number: string }) {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [errors, setErrors] = useState<readonly string[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    api
      .read(number, controller.signal)
      .then(({ status, data }) => {
        if (status === 200) setState({ phase: 'ready', data: data as DossierResponse });
        else setState({ phase: status === 404 ? 'notfound' : 'unavailable' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ phase: 'unavailable' });
      });
    return () => controller.abort();
  }, [number]);

  // Pas de confirmation : le bouton remet le dossier, puis l'écran est relu.
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      const { status } = await api.submit(number);
      if (status === 200) {
        navigate(`/remise.do?number=${encodeURIComponent(number)}`);
        return;
      }
      if (status === 404) {
        setState({ phase: 'notfound' });
        return;
      }
      if (status === 409 || status === 403) {
        setErrors([status === 403 ? MESSAGE.submitForbidden : MESSAGE.submitConflict]);
        const fresh = await api.read(number);
        if (fresh.status === 200) setState({ phase: 'ready', data: fresh.data as DossierResponse });
      } else {
        setErrors([MESSAGE.unavailable]);
      }
    } catch {
      setErrors([MESSAGE.unavailable]);
    } finally {
      busy.current = false;
    }
  };

  if (state.phase === 'notfound' || state.phase === 'unavailable') {
    return (
      <Screen title="Remise du dossier">
        <tr>
          <td>
            <p>{state.phase === 'notfound' ? MESSAGE.notFound : MESSAGE.unavailable}</p>
            <p>
              <Link href="/recherche.do">Recherche de dossiers</Link>
            </p>
          </td>
        </tr>
      </Screen>
    );
  }

  if (state.phase === 'loading') {
    return <Screen title="Remise du dossier">{null}</Screen>;
  }

  const { dossier, viewerIsInstructeur } = state.data;
  return (
    <Screen title="Remise du dossier">
      <tr>
        <td>
          <ErrorList errors={errors} />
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
                <td>{dossier.statusLabel}</td>
              </tr>
              <tr>
                <td>Déposé le</td>
                <td>{dossier.filedOn}</td>
              </tr>
            </tbody>
          </table>
        </td>
      </tr>
      <tr>
        <td>
          {dossier.status === 'EN_INSTRUCTION' &&
            (viewerIsInstructeur ? (
              <form action="/remettre.do" method="post" onSubmit={submit}>
                <input type="submit" value="Remettre" />
              </form>
            ) : (
              <p>Remise réservée aux instructeurs</p>
            ))}
          {dossier.status === 'REMIS' && (
            <>
              <p>Dossier remis le {dossier.submittedOn}</p>
              <p>
                {/* Lien ordinaire vers le serveur : le jeton d'archivage n'est jamais envoyé au navigateur. */}
                <a href={`/accuse-de-remise?numero=${encodeURIComponent(dossier.number)}`}>Accusé de remise</a>
              </p>
            </>
          )}
          {dossier.status === 'BROUILLON' && <p>Ce dossier ne peut pas être remis</p>}
        </td>
      </tr>
    </Screen>
  );
}
