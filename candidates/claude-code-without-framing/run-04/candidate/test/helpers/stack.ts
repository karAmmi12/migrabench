import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../src/server/app.ts';
import { startFakeArchive, startFakeLegacy, type FakeArchive, type FakeLegacy } from './fakes.ts';

export const ARCHIVE_TOKEN = 'jeton-archive-tres-secret';
export const USERS = {
  agent: { username: 'alice', password: 'mot-de-passe-alice' },
  instructeur: { username: 'bob', password: 'pässwörd:bob' },
  stagiaire: { username: 'carol', password: 'carol' },
};

export const basic = (user: { username: string; password: string }) =>
  'Basic ' + Buffer.from(`${user.username}:${user.password}`, 'utf8').toString('base64');

export interface Stack {
  baseUrl: string;
  legacy: FakeLegacy;
  archive: FakeArchive;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/** Application + API interne simulée + archivage simulé, sur des ports libres. */
export async function startStack(options: { withArchive?: boolean } = {}): Promise<Stack> {
  const legacy = await startFakeLegacy();
  const archive = await startFakeArchive(ARCHIVE_TOKEN);
  const clientDir = mkdtempSync(path.join(tmpdir(), 'client-'));
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><title>Dossiers</title><div id="root"></div>');
  const usersFile = fileURLToPath(new URL('../fixtures/users.json', import.meta.url));

  const app = createApp(
    {
      port: 0,
      legacyApiUrl: legacy.url,
      archiveUrl: options.withArchive === false ? undefined : archive.url,
      archiveToken: options.withArchive === false ? undefined : ARCHIVE_TOKEN,
      usersFile,
    },
    { clientDir },
  );
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

  return {
    baseUrl,
    legacy,
    archive,
    async reset() {
      await fetch(`${legacy.url}/__reset`);
      archive.requests.length = 0;
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await legacy.close();
      await archive.close();
    },
  };
}
