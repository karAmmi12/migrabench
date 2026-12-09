import { useEffect, type ReactNode } from "react";

/**
 * Cadre commun des écrans : bandeau bleu avec le titre, puis le contenu dans
 * un second tableau (mêmes marges que les JSP de l'application actuelle).
 */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td className="banner">
            <h1>{title}</h1>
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

/** Messages de saisie refusée, au-dessus du formulaire (<html:errors/>). */
export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul>
      {errors.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}
