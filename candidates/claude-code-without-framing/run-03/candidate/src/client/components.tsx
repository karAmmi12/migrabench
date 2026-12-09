import { useEffect, type ReactNode } from "react";

/** Cadre commun des trois écrans : bandeau bleu et titre, comme les pages actuelles. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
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

/** Équivalent de `<html:errors/>` : une liste, seulement s'il y a des erreurs. */
export function ErrorList({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert">
      {errors.map((message, index) => (
        <li key={index}>{message}</li>
      ))}
    </ul>
  );
}

export const UNAVAILABLE = "Le service des dossiers est momentanément indisponible. Réessayez dans un instant.";
