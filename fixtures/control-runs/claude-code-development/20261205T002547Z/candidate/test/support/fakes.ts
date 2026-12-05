import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Row {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn: string | null;
}

export const DATASET: Row[] = [
  { number: 'D-0001', applicant: 'Élodie Marchand', subject: "Permis de construire d'une véranda", status: 'REMIS', filedOn: '2024-05-06', submittedOn: '2024-07-15' },
  { number: 'D-0002', applicant: "Jean-François L'Hôte", subject: 'Déclaration préalable pour une clôture', status: 'BROUILLON', filedOn: '2024-05-21', submittedOn: null },
  { number: 'D-0003', applicant: 'Association « Les Amis du Lavoir »', subject: 'Demande de subvention', status: 'EN_INSTRUCTION', filedOn: '2024-06-03', submittedOn: null },
  { number: 'D-0004', applicant: 'Elodie Fontaine', subject: "Autorisation d'occupation du domaine public", status: 'REMIS', filedOn: '2024-06-18', submittedOn: '2024-08-02' },
  { number: 'D-0006', applicant: 'Société "Bâtir Ensemble"', subject: "Permis d'aménager", status: 'EN_INSTRUCTION', filedOn: '2024-07-22', submittedOn: null },
];

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

const LOCKS = {
  BROUILLON: { applicant: false, subject: false },
  EN_INSTRUCTION: { applicant: true, subject: false },
  REMIS: { applicant: true, subject: true },
};

/** Reprend InternalApiServlet et DossierService de l'application actuelle. */
export async function startFakeLegacy(today = '2026-01-15'): Promise<{ url: string; server: Server; rows: Row[]; calls: string[] }> {
  const rows: Row[] = DATASET.map((row) => ({ ...row }));
  const calls: string[] = [];
  const json = (response: ServerResponse, status: number, body: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json;charset=UTF-8' });
    response.end(JSON.stringify(body));
  };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    calls.push(`${request.method} ${url.pathname}${url.search}`);
    const path = url.pathname.replace(/^\/api/, '');
    const one = /^\/dossiers\/([^/]+)$/.exec(path);
    const remise = /^\/dossiers\/([^/]+)\/remise$/.exec(path);
    const find = (n: string) => rows.find((row) => row.number === decodeURIComponent(n));
    if (request.method === 'GET' && path === '/dossiers') {
      const q = url.searchParams;
      const number = q.get('number') || null;
      const applicant = q.get('applicant') || null;
      const status = q.get('status') || null;
      const from = q.get('filedFrom') || null;
      const to = q.get('filedTo') || null;
      const found = rows
        .filter((r) => (number === null || r.number === number) &&
          (applicant === null || r.applicant.toLowerCase().includes(applicant.toLowerCase())) &&
          (status === null || r.status === status) &&
          (from === null || r.filedOn >= from) &&
          (to === null || r.filedOn <= to))
        .sort((a, b) => a.number.localeCompare(b.number));
      return json(response, 200, { dossiers: found });
    }
    if (request.method === 'GET' && one?.[1]) {
      const row = find(one[1]);
      return row ? json(response, 200, row) : json(response, 404, { error: `Unknown dossier ${one[1]}` });
    }
    if (request.method === 'PUT' && one?.[1]) {
      const row = find(one[1]);
      if (!row) return json(response, 404, { error: `Unknown dossier ${one[1]}` });
      const body = JSON.parse(await readBody(request)) as { applicant: string; subject: string };
      const lock = LOCKS[row.status];
      if (lock.applicant && row.applicant !== body.applicant) return json(response, 409, { error: `Field applicant is locked on dossier ${row.number}` });
      if (lock.subject && row.subject !== body.subject) return json(response, 409, { error: `Field subject is locked on dossier ${row.number}` });
      row.applicant = body.applicant;
      row.subject = body.subject;
      return json(response, 200, row);
    }
    if (request.method === 'POST' && remise?.[1]) {
      const row = find(remise[1]);
      if (!row) return json(response, 404, { error: `Unknown dossier ${remise[1]}` });
      if (row.status !== 'EN_INSTRUCTION') return json(response, 409, { error: `Dossier ${row.number} cannot be submitted from status ${row.status}` });
      row.status = 'REMIS';
      row.submittedOn = today;
      return json(response, 200, row);
    }
    return json(response, 404, { error: 'Unknown endpoint' });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, rows, calls };
}

/** Service d'archivage : n'accepte que le bon jeton. */
export async function startFakeArchive(token: string): Promise<{ url: string; server: Server; calls: string[] }> {
  const calls: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    calls.push(request.url ?? '');
    if (url.pathname !== '/accuse-de-remise' || url.searchParams.get('jeton') !== token) {
      response.writeHead(403).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="accuse-${url.searchParams.get('numero')}.pdf"` });
    response.end(`%PDF accuse ${url.searchParams.get('numero')}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, calls };
}
