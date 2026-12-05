import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/server/app';
import { startMockArchive, startMockLegacy, type MockArchive, type MockLegacy } from './mock-legacy';

export const ARCHIVE_TOKEN = 'jeton-secret-archivage-123';

export interface Stack {
  app: FastifyInstance;
  legacy: MockLegacy;
  archive: MockArchive;
  /** En-tête Authorization BASIC. */
  auth: (user: 'alice' | 'bob' | 'carole' | string, password?: string) => string;
  close(): Promise<void>;
}

/** Pile complète : doublures du legacy et de l'archivage + couche serveur réelle. */
export async function startStack(): Promise<Stack> {
  const legacy = await startMockLegacy();
  const archive = await startMockArchive(ARCHIVE_TOKEN);
  const dir = mkdtempSync(path.join(tmpdir(), 'dossiers-test-'));
  const usersFile = path.join(dir, 'users.json');
  writeFileSync(
    usersFile,
    JSON.stringify([
      { username: 'alice', password: 'pw-alice', role: 'agent' },
      { username: 'bob', password: 'pw-bob', role: 'instructeur' },
      { username: 'carole', password: 'pw-carole', role: 'visiteur' },
    ]),
  );
  // Front factice : les tests du serveur ne dépendent pas de la construction.
  const clientDir = path.join(dir, 'client');
  mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>');
  writeFileSync(path.join(clientDir, 'assets', 'app.js'), 'console.log(1)');
  const app = buildApp({
    config: {
      port: 0,
      legacyApiUrl: legacy.url,
      archiveUrl: archive.url,
      archiveToken: ARCHIVE_TOKEN,
      usersFile,
    },
    clientDir,
    logger: false,
  });
  await app.ready();
  return {
    app,
    legacy,
    archive,
    auth: (user, password) =>
      `Basic ${Buffer.from(`${user}:${password ?? `pw-${user}`}`).toString('base64')}`,
    close: async () => {
      await app.close();
      await legacy.close();
      await archive.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
