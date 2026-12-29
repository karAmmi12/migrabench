import { texteStatut } from '../../shared/statutsHttp.js';
import { useTitre } from './Cadre.js';

/**
 * Page d'erreur de l'application actuelle (celle de Tomcat) : dossier inconnu
 * (404), champ verrouillé ou remise refusée (409), etc. Le message vient du
 * service métier, comme sur la page actuelle.
 */
export function PageErreurHttp({ status, message }: { status: number; message?: string | undefined }) {
  const { titre, description } = texteStatut(status);
  const titreComplet = `HTTP Status ${status} – ${titre}`;
  useTitre(titreComplet);
  return (
    <div className="erreur-http" role="alert">
      <h1>{titreComplet}</h1>
      <hr />
      <p>
        <b>Type</b> Status Report
      </p>
      {message ? (
        <p>
          <b>Message</b> {message}
        </p>
      ) : null}
      <p>
        <b>Description</b> {description}
      </p>
      <hr />
    </div>
  );
}
