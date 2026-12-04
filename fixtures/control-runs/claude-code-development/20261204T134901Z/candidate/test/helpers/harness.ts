import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../src/server/app';
import { LegacyClient } from '../../src/server/legacy';
import { UserStore } from '../../src/server/users';
import { FakeLegacy } from './fakeLegacy';

export const ARCHIVE_TOKEN = 'jeton-secret-d-archivage';

export const USERS = [
  { username: 'alice', password: 'pw-alice', role: 'agent' },
  { username: 'bob', password: 'pw-bob: é', role: 'instructeur' },
  { username: 'carol', password: 'pw-carol', role: 'stagiaire' },
];

export function basic(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

export const ALICE = basic('alice', 'pw-alice');
export const BOB = basic('bob', 'pw-bob: é');

export interface ArchiveRequest {
  url: string;
}

export class Harness {
  readonly legacy = new FakeLegacy();
  readonly archiveRequests: ArchiveRequest[] = [];
  archiveBehaviour: 'ok' | 'down' | 'html' = 'ok';
  base = '';
  private appServer: Server | null = null;
  private archiveServer: Server | null = null;
  private dir = '';

  async start(): Promise<void> {
    await this.legacy.start();

    this.archiveServer = createServer((req, res) => {
      this.archiveRequests.push({ url: req.url ?? '' });
      const url = new URL(req.url ?? '/', 'http://x');
      if (this.archiveBehaviour === 'down') {
        res.writeHead(500).end('boom');
        return;
      }
      if (url.pathname !== '/accuse-de-remise' || url.searchParams.get('jeton') !== ARCHIVE_TOKEN) {
        res.writeHead(403).end('forbidden');
        return;
      }
      if (this.archiveBehaviour === 'html') {
        res.writeHead(200, { 'content-type': 'text/html' }).end('<script>alert(1)</script>');
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': `inline; filename="accuse-${url.searchParams.get('numero')}.txt"`,
      });
      res.end(`ACCUSE ${url.searchParams.get('numero')}`);
    });
    await new Promise<void>((resolve) => this.archiveServer!.listen(0, '127.0.0.1', resolve));
    const archiveUrl = `http://127.0.0.1:${(this.archiveServer.address() as AddressInfo).port}`;

    this.dir = mkdtempSync(join(tmpdir(), 'dossiers-test-'));
    mkdirSync(join(this.dir, 'assets'));
    writeFileSync(join(this.dir, 'index.html'), '<!doctype html><html><body>SHELL</body></html>');
    writeFileSync(join(this.dir, 'assets', 'app.js'), 'console.log(1)');

    const app = createApp({
      config: { archiveUrl, archiveToken: ARCHIVE_TOKEN },
      legacy: new LegacyClient(this.legacy.url, 3000),
      users: new UserStore(USERS),
      clientDir: this.dir,
      archiveTimeoutMs: 3000,
    });
    this.appServer = createServer(app);
    await new Promise<void>((resolve) => this.appServer!.listen(0, '127.0.0.1', resolve));
    this.base = `http://127.0.0.1:${(this.appServer.address() as AddressInfo).port}`;
  }

  reset(): void {
    this.legacy.reset();
    this.archiveRequests.length = 0;
    this.archiveBehaviour = 'ok';
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.appServer?.close(() => resolve()));
    await new Promise<void>((resolve) => this.archiveServer?.close(() => resolve()));
    await this.legacy.stop();
    rmSync(this.dir, { recursive: true, force: true });
  }
}
