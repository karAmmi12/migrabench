/**
 * Accusé de remise du service d'archivage. Dans l'application actuelle le lien
 * pointe directement le service d'archivage, jeton compris, dans la page :
 * le jeton est lisible par tout utilisateur. Ici, le jeton reste dans la
 * couche serveur : le lien du navigateur vise /accuse-de-remise?numero= et le
 * serveur appelle le service d'archivage avec le jeton.
 */
export interface ReponseArchive {
  status: number;
  contentType: string;
  corps: Buffer;
}

export class ArchiveIndisponible extends Error {}

export interface ClientArchive {
  accuse(numero: string): Promise<ReponseArchive>;
}

const CHEMIN = '/accuse-de-remise';

/** ARCHIVE_URL peut désigner le service ou directement l'adresse /accuse-de-remise. */
export function adresseAccuse(archiveUrl: string, jeton: string, numero: string): URL {
  const url = new URL(archiveUrl);
  const chemin = url.pathname.replace(/\/+$/, '');
  url.pathname = chemin.endsWith(CHEMIN) ? chemin : chemin + CHEMIN;
  url.search = '';
  url.hash = '';
  url.searchParams.set('jeton', jeton);
  url.searchParams.set('numero', numero);
  return url;
}

export function creerClientArchive(archiveUrl: string | null, jeton: string | null, delaiMs = 10_000): ClientArchive {
  return {
    async accuse(numero) {
      if (!archiveUrl || !jeton) throw new ArchiveIndisponible('Service d’archivage non configuré');
      let reponse: Response;
      try {
        reponse = await fetch(adresseAccuse(archiveUrl, jeton, numero), {
          headers: { Accept: 'text/html' },
          signal: AbortSignal.timeout(delaiMs),
          redirect: 'error',
        });
      } catch {
        throw new ArchiveIndisponible('Service d’archivage injoignable');
      }
      const corps = Buffer.from(await reponse.arrayBuffer());
      return {
        status: reponse.status,
        contentType: reponse.headers.get('content-type') ?? 'text/html; charset=UTF-8',
        corps,
      };
    },
  };
}
