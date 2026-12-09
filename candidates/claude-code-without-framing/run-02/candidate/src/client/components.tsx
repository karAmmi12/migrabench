import { useEffect, type ReactNode, type RefObject } from 'react';
import { Link } from './router';

/** Cadre commun des écrans : bandeau bleu avec le titre, puis le contenu. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <table className="frame">
      <tbody>
        <tr>
          <td className="band">
            <h1>{title}</h1>
          </td>
        </tr>
        <tr>
          <td>{children}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Équivalent de <html:errors/> : liste des messages de la saisie refusée. */
export function Errors({ messages }: { messages: string[] }) {
  if (messages.length === 0) {
    return null;
  }
  return (
    <ul className="errors" role="alert">
      {messages.map((message, index) => (
        <li key={index}>{message}</li>
      ))}
    </ul>
  );
}

/** Donne le focus au champ à l'affichage de l'écran, comme l'attribut focus de <html:form>. */
export function useFocusOnLoad(ref: RefObject<HTMLInputElement | null>, ready: boolean, tick = 0) {
  useEffect(() => {
    if (ready) {
      ref.current?.focus();
    }
  }, [ref, ready, tick]);
}

/** Page d'erreur HTTP : dossier inconnu (404), refus métier (409), panne. */
export function ErrorScreen({ status, message }: { status: number; message: string }) {
  const title = status === 404 ? 'Dossier introuvable' : 'Erreur';
  return (
    <Screen title={title}>
      <p>
        {status > 0 ? `Erreur ${status}` : 'Erreur'}
        {message ? ` : ${message}` : ''}
      </p>
      <p>
        <Link href="/recherche.do">Recherche de dossiers</Link>
      </p>
    </Screen>
  );
}
