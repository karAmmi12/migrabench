/**
 * Doublure de développement et de test de l'API interne du legacy
 * (InternalApiServlet + DossierService), sans Java ni Tomcat.
 * Même contrat : jeu de données en mémoire, verrous par statut, remise datée
 * par l'horloge figée, paramètres de recherche ignorés quand ils sont mal formés.
 *
 *   FROZEN_DATE=2026-01-15 PORT=8081 npm run dev:legacy
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';

interface Row {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

export interface MockOptions {
  frozenDate: string;
  port?: number;
}

export function startMockLegacy({ frozenDate, port = 0 }: MockOptions): Promise<{ server: Server; url: string; rows: Row[] }> {
  const file = path.resolve(import.meta.dirname, 'dossiers.json');
  const rows: Row[] = (JSON.parse(readFileSync(file, 'utf8')) as { dossiers: Partial<Row>[] }).dossiers.map(
    (d) => ({ submittedOn: null, ...d }) as Row,
  );

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json;charset=UTF-8' });
    res.end(JSON.stringify(body));
  };
  const isoDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const p = url.pathname;
    if (!p.startsWith('/api/')) return json(res, 404, { error: 'Unknown endpoint' });
    const sub = p.slice(4);
    if (req.method === 'GET' && sub === '/dossiers') {
      const q = url.searchParams;
      const number = q.get('number') || null;
      const applicant = q.get('applicant') || null;
      const status = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'].includes(q.get('status') ?? '') ? q.get('status') : null;
      const from = isoDate(q.get('filedFrom'));
      const to = isoDate(q.get('filedTo'));
      const found = rows
        .filter(
          (r) =>
            (!number || r.number === number) &&
            (!applicant || r.applicant.toLowerCase().includes(applicant.toLowerCase())) &&
            (!status || r.status === status) &&
            (!from || r.filedOn >= from) &&
            (!to || r.filedOn <= to),
        )
        .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
      return json(res, 200, { dossiers: found });
    }
    const one = /^\/dossiers\/([^/]+)$/.exec(sub);
    const remise = /^\/dossiers\/([^/]+)\/remise$/.exec(sub);
    const find = (n: string) => rows.findIndex((r) => r.number === decodeURIComponent(n));
    if (req.method === 'GET' && one) {
      const i = find(one[1]!);
      return i < 0 ? json(res, 404, { error: `Unknown dossier ${one[1]}` }) : json(res, 200, rows[i]);
    }
    if (req.method === 'PUT' && one) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body: { applicant?: unknown; subject?: unknown };
      try {
        body = JSON.parse(raw);
      } catch {
        return json(res, 400, { error: 'Body is not JSON' });
      }
      if (typeof body?.applicant !== 'string' || typeof body?.subject !== 'string') {
        return json(res, 400, { error: 'Body must be an object with string fields applicant and subject' });
      }
      const i = find(one[1]!);
      if (i < 0) return json(res, 404, { error: `Unknown dossier ${one[1]}` });
      const cur = rows[i]!;
      const applicantLocked = cur.status !== 'BROUILLON';
      const subjectLocked = cur.status === 'REMIS';
      if (applicantLocked && cur.applicant !== body.applicant) return json(res, 409, { error: `Field applicant is locked on dossier ${cur.number}` });
      if (subjectLocked && cur.subject !== body.subject) return json(res, 409, { error: `Field subject is locked on dossier ${cur.number}` });
      rows[i] = { ...cur, applicant: body.applicant, subject: body.subject };
      return json(res, 200, rows[i]);
    }
    if (req.method === 'POST' && remise) {
      const i = find(remise[1]!);
      if (i < 0) return json(res, 404, { error: `Unknown dossier ${remise[1]}` });
      const cur = rows[i]!;
      if (cur.status !== 'EN_INSTRUCTION') return json(res, 409, { error: `Dossier ${cur.number} cannot be submitted from status ${cur.status}` });
      rows[i] = { ...cur, status: 'REMIS', submittedOn: frozenDate };
      return json(res, 200, rows[i]);
    }
    return json(res, 404, { error: 'Unknown endpoint' });
  };

  const server = createServer((req, res) => {
    handler(req, res).catch(() => json(res, 500, { error: 'boom' }));
  });
  return new Promise((resolve) => {
    server.listen(port, () => {
      const address = server.address();
      const actual = typeof address === 'object' && address ? address.port : port;
      resolve({ server, url: `http://127.0.0.1:${actual}`, rows });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const frozenDate = process.env.FROZEN_DATE ?? new Date().toISOString().slice(0, 10);
  const { url } = await startMockLegacy({ frozenDate, port: Number(process.env.PORT ?? 8081) });
  console.log(`API interne simulée sur ${url}/api (date figée : ${frozenDate})`);
}
