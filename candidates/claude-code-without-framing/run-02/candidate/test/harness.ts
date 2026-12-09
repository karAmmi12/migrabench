import { writeFileSync, mkdtempSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server/app';
import { parseUsers, type Config } from '../src/server/config';
import { startFakeArchive, type FakeArchive } from './fakeArchive';
import { startFakeLegacy, type FakeLegacy } from './fakeLegacy';

export const USERS = [
  { username: 'alice', password: 'pw-alice', role: 'agent' },
  { username: 'bob', password: 'pä:ss', role: 'instructeur' },
  { username: 'carol', password: 'pw-carol', role: 'stagiaire' },
];

export const AGENT = basic('alice', 'pw-alice');
export const INSTRUCTEUR = basic('bob', 'pä:ss');

export function basic(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`;
}

export interface Harness {
  base: string;
  legacy: FakeLegacy;
  archive: FakeArchive;
  clientDir: string;
  close(): Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const legacy = await startFakeLegacy();
  const archive = await startFakeArchive();
  const clientDir = mkdtempSync(path.join(os.tmpdir(), 'client-'));
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><title>shell</title>');
  const config: Config = {
    port: 0,
    legacyApiUrl: legacy.url,
    archiveUrl: archive.url,
    archiveToken: archive.token,
    users: parseUsers(JSON.stringify(USERS), 'test'),
  };
  const app = createApp(config, { clientDir });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    legacy,
    archive,
    clientDir,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await legacy.close();
      await archive.close();
    },
  };
}

export const MUTATION_HEADERS = { 'X-Requested-With': 'dossiers', 'Content-Type': 'application/json' };
