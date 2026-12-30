import { Page } from '../components.tsx';

/** Dossier inconnu (404) ou service injoignable : pas de écran dédié dans le legacy, la page d'erreur de Tomcat. */
export function Problem({ title, message }: { title: string; message: string }) {
  return (
    <Page title={title}>
      <tr>
        <td>
          <p role="alert">{message}</p>
        </td>
      </tr>
    </Page>
  );
}

export function MissingDossier() {
  return <Problem title="Dossier introuvable" message="Dossier introuvable" />;
}
