/**
 * Accusé de remise. Le legacy mettait le jeton d'archivage dans le lien de la
 * page, donc dans le navigateur. Ici le navigateur demande l'accusé à cette
 * application, qui appelle le service d'archivage avec le jeton et renvoie la
 * réponse : le jeton et l'adresse du service ne quittent jamais le serveur.
 */
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { Response as ExpressResponse } from 'express';

export interface ArchiveConfig {
  url: string;
  token: string;
}

const MAX_REDIRECTS = 3;

async function fetchArchive(config: ArchiveConfig, number: string): Promise<Response> {
  const origin = new URL(config.url).origin;
  let target = new URL(`${config.url}/accuse-de-remise`);
  target.searchParams.set('jeton', config.token);
  target.searchParams.set('numero', number);

  for (let hop = 0; ; hop++) {
    const upstream = await fetch(target, {
      redirect: 'manual',
      headers: { Accept: '*/*' },
      signal: AbortSignal.timeout(60_000),
    });
    const location = upstream.headers.get('location');
    if (upstream.status >= 300 && upstream.status < 400 && location) {
      const next = new URL(location, target);
      // Le jeton ne suit une redirection que si elle reste sur le service d'archivage.
      if (next.origin !== origin || hop >= MAX_REDIRECTS) {
        await upstream.body?.cancel();
        throw new Error('Redirection refusée');
      }
      await upstream.body?.cancel();
      target = next;
      continue;
    }
    return upstream;
  }
}

/** Renvoie l'accusé du dossier `number` dans `res`. */
export async function relayReceipt(config: ArchiveConfig, number: string, res: ExpressResponse): Promise<void> {
  let upstream: Response;
  try {
    upstream = await fetchArchive(config, number);
  } catch {
    res.status(502).type('text/plain; charset=utf-8').send("Le service d'archivage est indisponible.");
    return;
  }

  if (upstream.status === 404) {
    await upstream.body?.cancel();
    res.status(404).type('text/plain; charset=utf-8').send('Aucun accusé de remise pour ce dossier.');
    return;
  }
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel();
    res.status(502).type('text/plain; charset=utf-8').send("Le service d'archivage est indisponible.");
    return;
  }

  res.status(200);
  for (const name of ['content-type', 'content-disposition', 'content-length']) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.setHeader('Cache-Control', 'private, no-store');
  const stream = Readable.fromWeb(upstream.body as WebReadableStream<Uint8Array>);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
