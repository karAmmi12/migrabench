import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeArchive {
  url: string;
  token: string;
  requests: string[];
  close(): Promise<void>;
}

/** Double du service d'archivage : /accuse-de-remise?jeton=&numero= */
export async function startFakeArchive(token = 'jeton-secret-42'): Promise<FakeArchive> {
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    requests.push(req.url ?? '');
    if (url.pathname !== '/accuse-de-remise' || url.searchParams.get('jeton') !== token) {
      res.writeHead(403).end();
      return;
    }
    const numero = url.searchParams.get('numero');
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `inline; filename="accuse-${numero}.txt"`,
    });
    res.end(`Accusé de remise ${numero}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    token,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
