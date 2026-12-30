import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.ts';
import { startMockLegacy } from '../dev/mock-legacy.ts';

export const USERS = [
  { username: 'alice', password: 'mdp-alice', role: 'agent' },
  { username: 'bob', password: 'mdp:bob', role: 'instructeur' },
  { username: 'eve', password: 'mdp-eve', role: 'stagiaire' },
];
export const ARCHIVE_TOKEN = 'jeton-secret-archive';

export function basic(username: string): string {
  const user = USERS.find((u) => u.username === username)!;
  return `Basic ${Buffer.from(`${user.username}:${user.password}`).toString('base64')}`;
}

export interface Stack {
  url: string;
  archiveRequests: string[];
  close: () => Promise<void>;
}

/** Application complète : doublure du legacy, faux service d'archivage, couche serveur. */
export async function startStack(): Promise<Stack> {
  const legacy = await startMockLegacy({ frozenDate: '2026-01-15' });
  const archiveRequests: string[] = [];
  const archive = createServer((req, res) => {
    archiveRequests.push(req.url ?? '');
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/accuse-de-remise' && url.searchParams.get('jeton') === ARCHIVE_TOKEN) {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      res.end(`%PDF accusé ${url.searchParams.get('numero')}`);
    } else {
      res.writeHead(403).end('refusé');
    }
  });
  await new Promise<void>((resolve) => archive.listen(0, resolve));
  const archivePort = (archive.address() as { port: number }).port;

  const dir = mkdtempSync(path.join(tmpdir(), 'dossiers-test-'));
  writeFileSync(path.join(dir, 'users.json'), JSON.stringify(USERS));
  const clientDir = path.join(dir, 'client');
  await import('node:fs/promises').then((fs) => fs.mkdir(clientDir));
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><title>test</title><div id="root"></div>');

  const app = createApp({
    clientDir,
    config: {
      port: 0,
      legacyApiUrl: legacy.url,
      archiveUrl: `http://127.0.0.1:${archivePort}`,
      archiveToken: ARCHIVE_TOKEN,
      usersFile: path.join(dir, 'users.json'),
    },
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    url,
    archiveRequests,
    close: async () => {
      await Promise.all(
        [server, archive, legacy.server].map(
          (s) =>
            new Promise<void>((resolve) => {
              s.closeAllConnections();
              s.close(() => resolve());
            }),
        ),
      );
    },
  };
}
