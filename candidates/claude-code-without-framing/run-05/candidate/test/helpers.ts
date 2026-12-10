import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createApp } from '../src/server/app.js';
import { UserStore } from '../src/server/auth.js';
import type { Config } from '../src/server/config.js';

interface Record {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

const LOCKS = {
  BROUILLON: [false, false],
  EN_INSTRUCTION: [true, false],
  REMIS: [true, true],
} as const;

/**
 * Double de l'API interne de l'application actuelle (`InternalApiServlet` et
 * `DossierService`) : mêmes routes, mêmes statuts, mêmes règles métier.
 */
export class FakeLegacy {
  dossiers: Record[] = (
    JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/dossiers.json'), 'utf8')) as {
      dossiers: Partial<Record>[];
    }
  ).dossiers.map((d) => ({ submittedOn: null, ...d }) as Record);
  today = '2025-11-03';
  requests: string[] = [];
  server!: Server;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> {
    return new Promise((r) => this.server.close(() => r()));
  }

  private send(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json;charset=UTF-8' });
    res.end(JSON.stringify(body));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, 'http://x');
    this.requests.push(`${req.method} ${req.url}`);
    const path = decodeURIComponent(url.pathname).replace(/^\/api/, '');
    if (req.method === 'GET' && path === '/dossiers') {
      const q = url.searchParams;
      const number = q.get('number') || null;
      const applicant = q.get('applicant') || null;
      const status = q.get('status') || null;
      const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get('filedFrom') ?? '') ? q.get('filedFrom') : null;
      const to = /^\d{4}-\d{2}-\d{2}$/.test(q.get('filedTo') ?? '') ? q.get('filedTo') : null;
      const found = this.dossiers
        .filter(
          (d) =>
            (!number || d.number === number) &&
            (!applicant || d.applicant.toLowerCase().includes(applicant.toLowerCase())) &&
            (!status || d.status === status) &&
            (!from || d.filedOn >= from) &&
            (!to || d.filedOn <= to),
        )
        .sort((a, b) => (a.number < b.number ? -1 : 1));
      return this.send(res, 200, { dossiers: found });
    }
    const m = /^\/dossiers\/([^/]+)(\/remise)?$/.exec(path);
    if (!m) return this.send(res, 404, { error: 'Unknown endpoint' });
    const index = this.dossiers.findIndex((d) => d.number === m[1]);
    if (index < 0) return this.send(res, 404, { error: `Unknown dossier ${m[1]}` });
    const current = this.dossiers[index]!;
    if (req.method === 'GET' && !m[2]) return this.send(res, 200, current);
    if (req.method === 'PUT' && !m[2]) {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { applicant: string; subject: string };
      const [applicantLocked, subjectLocked] = LOCKS[current.status];
      if (applicantLocked && current.applicant !== body.applicant) {
        return this.send(res, 409, { error: `Field applicant is locked on dossier ${current.number}` });
      }
      if (subjectLocked && current.subject !== body.subject) {
        return this.send(res, 409, { error: `Field subject is locked on dossier ${current.number}` });
      }
      this.dossiers[index] = { ...current, applicant: body.applicant, subject: body.subject };
      return this.send(res, 200, this.dossiers[index]);
    }
    if (req.method === 'POST' && m[2]) {
      if (current.status !== 'EN_INSTRUCTION') {
        return this.send(res, 409, { error: `Dossier ${current.number} cannot be submitted` });
      }
      this.dossiers[index] = { ...current, status: 'REMIS', submittedOn: this.today };
      return this.send(res, 200, this.dossiers[index]);
    }
    return this.send(res, 404, { error: 'Unknown endpoint' });
  }
}

export interface Harness {
  base: string;
  legacy: FakeLegacy;
  archiveRequests: string[];
  stop(): Promise<void>;
}

export const AUTH = {
  agent: `Basic ${Buffer.from('alice:secret-a').toString('base64')}`,
  instructeur: `Basic ${Buffer.from('bob:p:wd é').toString('base64')}`,
  stranger: `Basic ${Buffer.from('eve:secret-e').toString('base64')}`,
};

/** Démarre la couche serveur contre de faux services interne et d'archivage. */
export async function startHarness(): Promise<Harness> {
  const legacy = new FakeLegacy();
  await legacy.start();

  const archiveRequests: string[] = [];
  const archive = createServer((req, res) => {
    archiveRequests.push(req.url!);
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="accuse.pdf"',
    });
    res.end('%PDF-faux');
  });
  await new Promise<void>((r) => archive.listen(0, '127.0.0.1', r));

  const dir = mkdtempSync(path.join(tmpdir(), 'dossiers-test-'));
  const clientDir = path.join(dir, 'client');
  mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
  writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(path.join(clientDir, 'assets', 'x.js'), '//');
  const usersFile = path.join(dir, 'users.json');
  writeFileSync(
    usersFile,
    JSON.stringify([
      { username: 'alice', password: 'secret-a', role: 'agent' },
      { username: 'bob', password: 'p:wd é', role: 'instructeur' },
      { username: 'eve', password: 'secret-e', role: 'visiteur' },
    ]),
  );
  const config: Config = {
    port: 0,
    legacyApiUrl: legacy.url,
    archiveUrl: `http://127.0.0.1:${(archive.address() as AddressInfo).port}`,
    archiveToken: 'jeton-tres-secret',
    usersFile,
  };
  const app = createApp({ config, users: new UserStore(usersFile), clientDir });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    legacy,
    archiveRequests,
    async stop() {
      server.closeAllConnections();
      archive.closeAllConnections();
      await Promise.all([
        new Promise((r) => server.close(r)),
        new Promise((r) => archive.close(r)),
        legacy.stop(),
      ]);
    },
  };
}
