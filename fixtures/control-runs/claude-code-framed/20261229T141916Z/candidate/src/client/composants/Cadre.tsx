import { useEffect, type ReactNode } from 'react';

/** Change le titre de l'onglet, comme le <title> de chaque JSP. */
export function useTitre(titre: string): void {
  useEffect(() => {
    document.title = titre;
  }, [titre]);
}

/**
 * Mise en page commune aux trois JSP : bandeau bleu avec le titre, puis une
 * table dont chaque enfant (<Ligne>) est une ligne.
 */
export function Cadre({ titre, children, occupe }: { titre: string; children?: ReactNode; occupe?: boolean }) {
  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0} aria-busy={occupe ? true : undefined}>
      <tbody>
        <tr>
          <td className="bandeau">
            <h1>{titre}</h1>
          </td>
        </tr>
        <tr>
          <td>
            <table width="100%" border={0} cellPadding={2} cellSpacing={0}>
              <tbody>{children}</tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function Ligne({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td>{children}</td>
    </tr>
  );
}

/** <html:errors/> : la liste des messages, en tête de page. */
export function ListeErreurs({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <ul role="alert">
      {messages.map((m, i) => (
        <li key={i}>{m}</li>
      ))}
    </ul>
  );
}
