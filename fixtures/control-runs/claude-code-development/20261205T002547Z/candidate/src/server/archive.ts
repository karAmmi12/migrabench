import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebStream } from 'node:stream/web';
import { HttpError } from './errors.js';

export interface Receipt {
  status: number;
  headers: Record<string, string>;
  body: Readable;
}

export interface ArchiveClient {
  /** Accusé de remise du dossier `number`, tel que le service d'archivage le sert. */
  receipt(number: string): Promise<Receipt>;
}

const TIMEOUT_MS = 15_000;
const PASSED_HEADERS = ['content-type', 'content-disposition', 'content-length'];

/**
 * L'écran actuel met le jeton dans le lien de l'accusé de remise, donc dans le navigateur.
 * Ici le jeton reste côté serveur : le navigateur demande l'accusé à cette application,
 * qui le lit auprès du service d'archivage.
 */
export function createArchiveClient(
  baseUrl: string | undefined,
  token: string | undefined,
  fetchImpl: typeof fetch = fetch,
): ArchiveClient {
  return {
    async receipt(number) {
      if (!baseUrl || !token) {
        throw new HttpError(503, "Le service d'archivage n'est pas configuré");
      }
      const url = new URL('/accuse-de-remise', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
      url.searchParams.set('jeton', token);
      url.searchParams.set('numero', number);
      let response: Response;
      try {
        response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        throw new HttpError(502, "Le service d'archivage ne répond pas");
      }
      if (response.status === 404) {
        await response.body?.cancel();
        throw new HttpError(404, 'Accusé de remise introuvable');
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new HttpError(502, "Le service d'archivage a refusé la requête");
      }
      const headers: Record<string, string> = {};
      for (const name of PASSED_HEADERS) {
        const value = response.headers.get(name);
        if (value !== null) {
          headers[name] = value;
        }
      }
      return { status: 200, headers, body: Readable.fromWeb(response.body as unknown as NodeWebStream) };
    },
  };
}
