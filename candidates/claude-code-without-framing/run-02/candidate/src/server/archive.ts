import { Readable } from 'node:stream';
import type { Response } from 'express';

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export class ArchiveClient {
  constructor(
    private readonly baseUrl: string | null,
    private readonly token: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  get available(): boolean {
    return this.baseUrl !== null && this.token !== null;
  }

  /**
   * Relaie l'accusé de remise du dossier. Le jeton d'accès reste dans la
   * couche serveur : le navigateur ne le voit jamais, ni dans une adresse ni
   * dans une réponse.
   */
  async relay(number: string, res: Response): Promise<void> {
    if (this.baseUrl === null || this.token === null) {
      res.status(503).type('text/plain; charset=utf-8').send("Service d'archivage indisponible.");
      return;
    }
    const origin = new URL(this.baseUrl).origin;
    let url = new URL(`${this.baseUrl}/accuse-de-remise`);
    url.searchParams.set('jeton', this.token);
    url.searchParams.set('numero', number);

    let upstream: globalThis.Response | undefined;
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const attempt = await this.fetchImpl(url, {
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const location = attempt.headers.get('location');
        if (attempt.status >= 300 && attempt.status < 400 && location) {
          await attempt.body?.cancel();
          const next = new URL(location, url);
          // Le jeton ne quitte jamais le service d'archivage.
          if (next.origin !== origin) {
            throw new Error('redirect-out');
          }
          url = next;
          continue;
        }
        upstream = attempt;
        break;
      }
    } catch {
      this.unavailable(res);
      return;
    }
    if (!upstream) {
      this.unavailable(res);
      return;
    }

    if (upstream.status === 404) {
      await upstream.body?.cancel();
      res.status(404).type('text/plain; charset=utf-8').send('Accusé de remise introuvable.');
      return;
    }
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      this.unavailable(res);
      return;
    }

    const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream';
    res.status(200).set('Content-Type', contentType).set('Cache-Control', 'private, no-store');
    const disposition = upstream.headers.get('content-disposition');
    if (disposition) res.set('Content-Disposition', disposition);
    const length = upstream.headers.get('content-length');
    if (length && upstream.headers.get('content-encoding') === null) res.set('Content-Length', length);
    // Un document HTML du service d'archivage ne doit pas s'exécuter dans notre origine.
    if (/^\s*(text\/html|application\/xhtml)/i.test(contentType)) {
      res.set('Content-Security-Policy', 'sandbox');
    }

    const body = Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream);
    body.on('error', () => res.destroy());
    body.pipe(res);
  }

  private unavailable(res: Response): void {
    if (!res.headersSent) {
      res.status(502).type('text/plain; charset=utf-8').send("Le service d'archivage est indisponible.");
    }
  }
}
