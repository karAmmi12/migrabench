/**
 * Doublures de l'application actuelle (API interne `/api`, mêmes règles que
 * `InternalApiServlet` et `DossierService`) et du service d'archivage, pour
 * les tests et pour essayer l'application sans Tomcat.
 *
 *   node test/helpers/fakes.ts   (Node 22.18+)
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

type Status = 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: Status;
  filedOn: string;
  submittedOn?: string | null;
}

const LOCKS: Record<Status, { applicant: boolean; subject: boolean }> = {
  BROUILLON: { applicant: false, subject: false },
  EN_INSTRUCTION: { applicant: true, subject: false },
  REMIS: { applicant: true, subject: true },
};

export interface FakeLegacy {
  server: Server;
  url: string;
  dossiers: Dossier[];
  requests: Array<{ method: string; url: string; body: string }>;
  close(): Promise<void>;
}

function listen(server: Server, port = 0): Promise<string> {
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`);
    });
  });
}

const close = (server: Server) => () =>
  new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });

export async function startFakeLegacy(options: { port?: number; today?: string } = {}): Promise<FakeLegacy> {
  const data = JSON.parse(
    readFileSync(fileURLToPath(new URL('../fixtures/dossiers.json', import.meta.url)), 'utf8'),
  ) as { dossiers: Dossier[] };
  const initial = data.dossiers.map((d) => ({ ...d, submittedOn: d.submittedOn ?? null }));
  const dossiers = initial.map((d) => ({ ...d }));
  const requests: FakeLegacy['requests'] = [];
  const today = options.today ?? '2025-11-03';

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json;charset=UTF-8' });
    res.end(JSON.stringify(body));
  };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    requests.push({ method: req.method ?? '', url: req.url ?? '', body: raw });

    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/__reset') {
      // Réservé aux tests : remet le jeu de données de départ.
      dossiers.splice(0, dossiers.length, ...initial.map((d) => ({ ...d })));
      requests.length = 0;
      return send(res, 200, {});
    }
    if (!url.pathname.startsWith('/api')) return send(res, 404, { error: 'Unknown endpoint' });
    const path = url.pathname.slice('/api'.length);
    const find = (n: string) => dossiers.findIndex((d) => d.number === n);

    if (req.method === 'GET' && path === '/dossiers') {
      const q = url.searchParams;
      const get = (k: string) => q.get(k) || null;
      const iso = (k: string) => {
        const v = get(k);
        return v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
      };
      const status = get('status') as Status | null;
      const found = dossiers
        .filter((d) => !get('number') || d.number === get('number'))
        .filter((d) => !get('applicant') || d.applicant.toLowerCase().includes(get('applicant')!.toLowerCase()))
        .filter((d) => !status || !(status in LOCKS) || d.status === status)
        .filter((d) => !iso('filedFrom') || d.filedOn >= iso('filedFrom')!)
        .filter((d) => !iso('filedTo') || d.filedOn <= iso('filedTo')!)
        .sort((a, b) => a.number.localeCompare(b.number));
      return send(res, 200, { dossiers: found });
    }

    const m = /^\/dossiers\/([^/]+)(\/remise)?$/.exec(path);
    if (!m) return send(res, 404, { error: 'Unknown endpoint' });
    const number = decodeURIComponent(m[1]!);
    const index = find(number);

    if (req.method === 'GET' && !m[2]) {
      return index < 0 ? send(res, 404, { error: `Unknown dossier ${number}` }) : send(res, 200, dossiers[index]);
    }
    if (req.method === 'PUT' && !m[2]) {
      let body: { applicant?: unknown; subject?: unknown };
      try {
        body = JSON.parse(raw);
      } catch {
        return send(res, 400, { error: 'Body is not JSON' });
      }
      if (typeof body.applicant !== 'string' || typeof body.subject !== 'string') {
        return send(res, 400, { error: 'Body must be an object with string fields applicant and subject' });
      }
      if (index < 0) return send(res, 404, { error: `Unknown dossier ${number}` });
      const current = dossiers[index]!;
      const lock = LOCKS[current.status];
      if (lock.applicant && current.applicant !== body.applicant) {
        return send(res, 409, { error: `Field applicant is locked on dossier ${number}` });
      }
      if (lock.subject && current.subject !== body.subject) {
        return send(res, 409, { error: `Field subject is locked on dossier ${number}` });
      }
      dossiers[index] = { ...current, applicant: body.applicant, subject: body.subject };
      return send(res, 200, dossiers[index]);
    }
    if (req.method === 'POST' && m[2]) {
      if (index < 0) return send(res, 404, { error: `Unknown dossier ${number}` });
      const current = dossiers[index]!;
      if (current.status !== 'EN_INSTRUCTION') {
        return send(res, 409, { error: `Dossier ${number} cannot be submitted from status ${current.status}` });
      }
      dossiers[index] = { ...current, status: 'REMIS', submittedOn: today };
      return send(res, 200, dossiers[index]);
    }
    return send(res, 405, { error: 'Method Not Allowed' });
  };

  const server = createServer((req, res) => void handler(req, res));
  const url = await listen(server, options.port);
  return { server, url, dossiers, requests, close: close(server) };
}

export interface FakeArchive {
  server: Server;
  url: string;
  requests: string[];
  close(): Promise<void>;
}

export async function startFakeArchive(token: string, options: { port?: number } = {}): Promise<FakeArchive> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? '');
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/accuse-de-remise' || url.searchParams.get('jeton') !== token) {
      res.writeHead(403).end('forbidden');
      return;
    }
    const numero = url.searchParams.get('numero') ?? '';
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `inline; filename="accuse-${numero}.txt"`,
    });
    res.end(`Accusé de remise du dossier ${numero}`);
  });
  const url = await listen(server, options.port);
  return { server, url, requests, close: close(server) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const legacy = await startFakeLegacy({ port: Number(process.env.FAKE_LEGACY_PORT ?? 8081) });
  const archive = await startFakeArchive(process.env.ARCHIVE_TOKEN ?? 'jeton-secret', {
    port: Number(process.env.FAKE_ARCHIVE_PORT ?? 8090),
  });
  console.log(`API interne simulée : ${legacy.url} ; archivage simulé : ${archive.url}`);
}
