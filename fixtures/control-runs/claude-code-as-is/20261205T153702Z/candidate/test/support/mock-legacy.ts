/**
 * Doublure de l'API interne du legacy (InternalApiServlet + DossierService),
 * pour tester sans Tomcat. Mêmes règles : tri par numéro, « contient » sans
 * casse mais avec accents, verrous par statut, remise EN_INSTRUCTION → REMIS.
 * Comme le vrai, elle ne valide aucune saisie et ignore l'identité.
 */
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface D {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

const here = path.dirname(fileURLToPath(import.meta.url));

export interface MockLegacy {
  url: string;
  requests: { method: string; url: string }[];
  close(): Promise<void>;
}

export async function startMockLegacy(frozenDate = '2025-11-01'): Promise<MockLegacy> {
  const raw = JSON.parse(readFileSync(path.join(here, 'dossiers.json'), 'utf8')) as { dossiers: Partial<D>[] };
  const dossiers: D[] = raw.dossiers.map((d) => ({ submittedOn: null, ...d }) as D);
  const requests: { method: string; url: string }[] = [];

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json;charset=UTF-8' });
    res.end(JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    requests.push({ method: req.method ?? '', url: req.url ?? '' });
    const p = url.pathname;
    const find = (n: string) => dossiers.findIndex((d) => d.number === n);

    if (req.method === 'GET' && p === '/api/dossiers') {
      const q = (k: string) => (url.searchParams.get(k) || null);
      const iso = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
      const number = q('number');
      const applicant = q('applicant');
      const status = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'].includes(q('status') ?? '') ? q('status') : null;
      const from = iso(q('filedFrom'));
      const to = iso(q('filedTo'));
      const found = dossiers
        .filter((d) => !number || d.number === number)
        .filter((d) => !applicant || d.applicant.toLowerCase().includes(applicant.toLowerCase()))
        .filter((d) => !status || d.status === status)
        .filter((d) => !from || d.filedOn >= from)
        .filter((d) => !to || d.filedOn <= to)
        .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
      return json(res, 200, { dossiers: found });
    }
    const one = /^\/api\/dossiers\/([^/]+)$/.exec(p);
    const sub = /^\/api\/dossiers\/([^/]+)\/remise$/.exec(p);
    if (one && req.method === 'GET') {
      const i = find(decodeURIComponent(one[1] as string));
      return i < 0 ? json(res, 404, { error: 'Unknown dossier' }) : json(res, 200, dossiers[i]);
    }
    if (one && req.method === 'PUT') {
      let body: { applicant?: unknown; subject?: unknown };
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return json(res, 400, { error: 'Body is not JSON' });
      }
      if (typeof body.applicant !== 'string' || typeof body.subject !== 'string') {
        return json(res, 400, { error: 'Body must be an object with string fields applicant and subject' });
      }
      const i = find(decodeURIComponent(one[1] as string));
      const cur = dossiers[i];
      if (!cur) return json(res, 404, { error: 'Unknown dossier' });
      if (cur.status !== 'BROUILLON' && cur.applicant !== body.applicant) {
        return json(res, 409, { error: `Field applicant is locked on dossier ${cur.number}` });
      }
      if (cur.status === 'REMIS' && cur.subject !== body.subject) {
        return json(res, 409, { error: `Field subject is locked on dossier ${cur.number}` });
      }
      dossiers[i] = { ...cur, applicant: body.applicant, subject: body.subject };
      return json(res, 200, dossiers[i]);
    }
    if (sub && req.method === 'POST') {
      const i = find(decodeURIComponent(sub[1] as string));
      const cur = dossiers[i];
      if (!cur) return json(res, 404, { error: 'Unknown dossier' });
      if (cur.status !== 'EN_INSTRUCTION') {
        return json(res, 409, { error: `Dossier ${cur.number} cannot be submitted from status ${cur.status}` });
      }
      dossiers[i] = { ...cur, status: 'REMIS', submittedOn: frozenDate };
      return json(res, 200, dossiers[i]);
    }
    return json(res, 404, { error: 'Unknown endpoint' });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export interface MockArchive {
  url: string;
  requests: string[];
  close(): Promise<void>;
}

/** Service d'archivage : l'accusé de remise exige le bon jeton. */
export async function startMockArchive(token: string): Promise<MockArchive> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? '');
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/accuse-de-remise') {
      res.writeHead(404).end();
      return;
    }
    if (url.searchParams.get('jeton') !== token) {
      res.writeHead(403).end('jeton refusé');
      return;
    }
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="accuse-${url.searchParams.get('numero')}.pdf"`,
    });
    res.end(`%PDF-1.4 accuse ${url.searchParams.get('numero')}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
