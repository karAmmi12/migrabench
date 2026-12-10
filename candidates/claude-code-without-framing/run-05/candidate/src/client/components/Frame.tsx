import { useEffect, type ReactNode } from 'react';

/** Bandeau bleu avec le titre de l'écran, puis le contenu. */
export function Frame({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <div className="frame">
      <div className="banner">
        <h1>{title}</h1>
      </div>
      <div className="content">{children}</div>
    </div>
  );
}

/** Liste des messages de saisie refusée ; rien si la liste est vide. */
export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert">
      {errors.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

export function ErrorView({ status, message }: { status: number; message: string }) {
  return (
    <Frame title={status > 0 ? `Erreur ${status}` : 'Erreur'}>
      <p role="alert">{message}</p>
    </Frame>
  );
}
