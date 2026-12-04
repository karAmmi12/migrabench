import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Record_ {
  number: string;
  applicant: string;
  subject: string;
  status: 'BROUILLON' | 'EN_INSTRUCTION' | 'REMIS';
  filedOn: string;
  submittedOn?: string | null;
}

export interface LoggedRequest {
  method: string;
  url: string;
  body: string;
}

export const FROZEN_DATE = '2025-11-03';

/**
 * Double de l'API interne `/api` de l'application actuelle, qui reprend les
 * règles de `InternalApiServlet` et `DossierService` : aucune validation de
 * saisie, verrou par statut (409), remise seulement depuis EN_INSTRUCTION.
 */
export class FakeLegacy {
  readonly requests: LoggedRequest[] = [];
  private dossiers: Record_[] = [];
  private server: Server | null = null;
  url = '';

  reset(): void {
    const file = join(process.cwd(), 'test', 'fixtures', 'dossiers.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { dossiers: Record_[] };
    this.dossiers = parsed.dossiers.map((d) => ({ ...d, submittedOn: d.submittedOn ?? null }));
    this.requests.length = 0;
  }

  get(number: string): Record_ {
    const found = this.dossiers.find((d) => d.number === number);
    if (!found) {
      throw new Error(`no ${number}`);
    }
    return found;
  }

  writes(): LoggedRequest[] {
    return this.requests.filter((r) => r.method !== 'GET');
  }

  async start(): Promise<void> {
    this.reset();
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(chunk as Buffer);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    this.requests.push({ method: req.method ?? '', url: req.url ?? '', body });

    const url = new URL(req.url ?? '/', 'http://x');
    const send = (status: number, json: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json;charset=UTF-8' });
      res.end(JSON.stringify(json));
    };
    const error = (status: number, message: string) => send(status, { error: message });

    if (url.pathname === '/api/dossiers' && req.method === 'GET') {
      const q = (name: string) => {
        const v = url.searchParams.get(name);
        return v === null || v === '' ? null : v;
      };
      const number = q('number');
      const applicant = q('applicant');
      const status = q('status');
      const from = q('filedFrom');
      const to = q('filedTo');
      const iso = (v: string | null) => (v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
      const knownStatus = ['BROUILLON', 'EN_INSTRUCTION', 'REMIS'].includes(status ?? '')
        ? status
        : null;
      const found = this.dossiers
        .filter((d) => number === null || d.number === number)
        .filter(
          (d) => applicant === null || d.applicant.toLowerCase().includes(applicant.toLowerCase()),
        )
        .filter((d) => knownStatus === null || d.status === knownStatus)
        .filter((d) => iso(from) === null || d.filedOn >= iso(from)!)
        .filter((d) => iso(to) === null || d.filedOn <= iso(to)!)
        .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
      send(200, { dossiers: found });
      return;
    }

    const match = /^\/api\/dossiers\/([^/]+)(\/remise)?$/.exec(url.pathname);
    if (!match) {
      error(404, 'Unknown endpoint');
      return;
    }
    const number = decodeURIComponent(match[1]!);
    const current = this.dossiers.find((d) => d.number === number);

    if (!match[2] && req.method === 'GET') {
      current ? send(200, current) : error(404, `Unknown dossier ${number}`);
      return;
    }
    if (!match[2] && req.method === 'PUT') {
      let json: { applicant?: unknown; subject?: unknown };
      try {
        json = JSON.parse(body);
      } catch {
        error(400, 'Body is not JSON');
        return;
      }
      if (typeof json.applicant !== 'string' || typeof json.subject !== 'string') {
        error(400, 'Body must be an object with string fields applicant and subject');
        return;
      }
      if (!current) {
        error(404, `Unknown dossier ${number}`);
        return;
      }
      const applicantLocked = current.status !== 'BROUILLON';
      const subjectLocked = current.status === 'REMIS';
      if (applicantLocked && current.applicant !== json.applicant) {
        error(409, `Field applicant is locked on dossier ${number}`);
        return;
      }
      if (subjectLocked && current.subject !== json.subject) {
        error(409, `Field subject is locked on dossier ${number}`);
        return;
      }
      current.applicant = json.applicant;
      current.subject = json.subject;
      send(200, current);
      return;
    }
    if (match[2] && req.method === 'POST') {
      if (!current) {
        error(404, `Unknown dossier ${number}`);
        return;
      }
      if (current.status !== 'EN_INSTRUCTION') {
        error(409, `Dossier ${number} cannot be submitted from status ${current.status}`);
        return;
      }
      current.status = 'REMIS';
      current.submittedOn = FROZEN_DATE;
      send(200, current);
      return;
    }
    error(405, 'Method not allowed');
  }
}
