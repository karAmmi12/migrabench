import { type ElementType, type ReactNode, useEffect } from 'react';

/** Élément <font> du legacy : même rendu, sans feuille de style. */
const Font = 'font' as unknown as ElementType;

const BLUE = { bgcolor: '#336699' } as const;

/**
 * Cadre commun des trois écrans, avec la structure en tableaux du legacy.
 * Les enfants sont des lignes <tr> du tableau intérieur.
 */
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td {...BLUE}>
            <Font color="#ffffff">
              <h1>{title}</h1>
            </Font>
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

/** Équivalent de <html:errors/> : liste <ul><li> au-dessus du formulaire. */
export function ErrorList({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul role="alert">
      {errors.map((message, i) => (
        <li key={i}>{message}</li>
      ))}
    </ul>
  );
}

export const MESSAGE = {
  unavailable: 'Le service est momentanément indisponible. Veuillez réessayer dans un instant.',
  notFound: 'Dossier introuvable.',
  saveConflict:
    "L'enregistrement est refusé : le statut du dossier a changé et un champ que vous avez modifié est maintenant verrouillé.",
  submitConflict: 'Ce dossier ne peut plus être remis : son statut a changé.',
  submitForbidden: 'Remise réservée aux instructeurs',
} as const;
