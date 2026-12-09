import { useEffect, type ReactNode } from 'react';
import { ApiError } from './api';

/** Bandeau et cadre communs aux trois écrans (même structure que les JSP). */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <table className="layout">
      <tbody>
        <tr>
          <td className="banner">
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

/** Équivalent de `<html:errors/>` : liste de messages au-dessus du formulaire. */
export function Errors({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <ul className="errors">
      {messages.map((message, index) => (
        <li key={index}>{message}</li>
      ))}
    </ul>
  );
}

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  502: 'Bad Gateway',
};

/** Page d'erreur : le legacy affichait la page d'erreur HTTP de Tomcat. */
export function ErrorPage({ error }: { error: ApiError }) {
  const status = error.status === 0 ? 502 : error.status;
  const text = STATUS_TEXT[status] ?? 'Error';
  const title = `HTTP Status ${status} – ${text}`;
  return (
    <Page title={title}>
      {error.message ? <p>{error.message}</p> : null}
    </Page>
  );
}
