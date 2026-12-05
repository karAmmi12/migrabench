import { useEffect, type ReactNode } from 'react';

/** Bandeau bleu et titre de l'écran, comme les trois JSP. Les lignes de `children` sont des <tr>. */
export function Frame({ title, documentTitle = title, children }: { title: string; documentTitle?: string; children: ReactNode }) {
  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <table width="100%" border={0} cellPadding={4} cellSpacing={0}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: '#336699' }}>
            <h1 style={{ color: '#ffffff' }}>{title}</h1>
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

/** Messages de validation, présentés comme <html:errors/> : une liste, avant le formulaire. */
export function Errors({ errors }: { errors: string[] }) {
  if (errors.length === 0) {
    return null;
  }
  return (
    <ul>
      {errors.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}
