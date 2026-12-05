import { Frame } from '../components/Frame.js';

const REASONS: Record<number, string> = {
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  502: 'Bad Gateway',
};

/** Page d'erreur HTTP, comme celle de Tomcat pour les requêtes refusées par l'application actuelle. */
export function ErrorScreen({ status, message }: { status: number; message: string }) {
  const heading = `HTTP Status ${status} – ${REASONS[status] ?? 'Error'}`;
  return (
    <Frame title={heading}>
      <tr>
        <td>{message !== '' && <p>{message}</p>}</td>
      </tr>
    </Frame>
  );
}
