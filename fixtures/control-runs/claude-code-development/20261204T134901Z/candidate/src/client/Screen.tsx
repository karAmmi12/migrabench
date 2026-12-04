import { useEffect, type ReactNode } from 'react';

/** Cadre commun des écrans : bandeau bleu avec le titre, puis le contenu. */
export function Screen({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <div className="screen">
      <div className="titlebar">
        <h1>{title}</h1>
      </div>
      <div className="content">{children}</div>
    </div>
  );
}

/** Messages de validation, en liste à puces comme l'application actuelle. */
export function Errors({ messages }: { messages: string[] }) {
  if (messages.length === 0) {
    return null;
  }
  return (
    <ul className="errors" role="alert">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

export function ErrorScreen({ status, message }: { status: number; message: string }) {
  return (
    <Screen title="Erreur">
      <p>{status > 0 ? `Erreur ${status} : ${message}` : message}</p>
    </Screen>
  );
}
