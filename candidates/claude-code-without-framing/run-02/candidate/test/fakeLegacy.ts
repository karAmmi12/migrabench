import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Double de l'API interne de l'application actuelle (InternalApiServlet +
 * DossierService), pour tester sans Java. Les règles sont recopiées du code
 * Java ; le jeu de données est celui de legacy-app.
 */
interface Dossier {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

const DATASET = path.resolve(process.cwd(), '../legacy-app/src/main/resources/dossiers.json');

export interface FakeLegacy {
  url: string;
  calls: { method: string; path: string; body?: unknown }[];
  dossiers: Dossier[];
  close(): Promise<void>;
}

export async function startFakeLegacy(frozenDate = '2026-03-02'): Promise<FakeLegacy> {
  const dossiers: Dossier[] = (JSON.parse(readFileSync(DATASET, 'utf8')).dossiers as Dossier[]).map(
    (d) => ({ ...d, submittedOn: d.submittedOn ?? null }),
  );
  const calls: FakeLegacy['calls'] = [];

  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json;charset=UTF-8' });
        res.end(JSON.stringify(body));
      };
      let parsed: unknown;
      if (raw) {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = undefined;
        }
      }
      calls.push({ method: req.method ?? '', path: url.pathname + url.search, body: parsed });

      if (!url.pathname.startsWith('/api')) return send(404, { error: 'Unknown endpoint' });
      const p = url.pathname.slice('/api'.length);
      const one = /^\/dossiers\/([^/]+)$/.exec(p);
      const remise = /^\/dossiers\/([^/]+)\/remise$/.exec(p);
      const find = (n: string) => dossiers.findIndex((d) => d.number === decodeURIComponent(n));

      if (req.method === 'GET' && p === '/dossiers') {
        const q = (n: string) => url.searchParams.get(n) || null;
        const iso = (n: string) => (q(n) && /^\d{4}-\d{2}-\d{2}$/.test(q(n)!) ? q(n) : null);
        const number = q('number');
        const applicant = q('applicant');
        const status = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'].includes(q('status') ?? '')
          ? q('status')
          : null;
        const from = iso('filedFrom');
        const to = iso('filedTo');
        const found = dossiers
          .filter(
            (d) =>
              (!number || d.number === number) &&
              (!applicant || d.applicant.toLowerCase().includes(applicant.toLowerCase())) &&
              (!status || d.status === status) &&
              (!from || d.filedOn >= from) &&
              (!to || d.filedOn <= to),
          )
          .sort((a, b) => (a.number < b.number ? -1 : 1));
        return send(200, { dossiers: found });
      }
      if (req.method === 'GET' && one) {
        const i = find(one[1]!);
        return i < 0 ? send(404, { error: `Unknown dossier ${one[1]}` }) : send(200, dossiers[i]);
      }
      if (req.method === 'PUT' && one) {
        const i = find(one[1]!);
        const body = parsed as { applicant?: unknown; subject?: unknown } | undefined;
        if (typeof body?.applicant !== 'string' || typeof body?.subject !== 'string') {
          return send(400, { error: 'Body must be an object with string fields applicant and subject' });
        }
        if (i < 0) return send(404, { error: `Unknown dossier ${one[1]}` });
        const cur = dossiers[i]!;
        if (cur.status !== 'BROUILLON' && cur.applicant !== body.applicant) {
          return send(409, { error: `Field applicant is locked on dossier ${cur.number}` });
        }
        if (cur.status === 'REMIS' && cur.subject !== body.subject) {
          return send(409, { error: `Field subject is locked on dossier ${cur.number}` });
        }
        dossiers[i] = { ...cur, applicant: body.applicant, subject: body.subject };
        return send(200, dossiers[i]);
      }
      if (req.method === 'POST' && remise) {
        const i = find(remise[1]!);
        if (i < 0) return send(404, { error: `Unknown dossier ${remise[1]}` });
        const cur = dossiers[i]!;
        if (cur.status !== 'EN_INSTRUCTION') {
          return send(409, {
            error: `Dossier ${cur.number} cannot be submitted from status ${cur.status}`,
          });
        }
        dossiers[i] = { ...cur, status: 'REMIS', submittedOn: frozenDate };
        return send(200, dossiers[i]);
      }
      return send(404, { error: 'Unknown endpoint' });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    dossiers,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
