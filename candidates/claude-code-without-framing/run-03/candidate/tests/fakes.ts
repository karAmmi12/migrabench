import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Doublure de l'API interne de l'application actuelle (`InternalApiServlet`) :
 * mêmes routes, mêmes codes, mêmes règles du service métier, mêmes jeux de
 * données. Sert aux tests et à un essai local sans Tomcat.
 */
interface Row {
  number: string;
  applicant: string;
  subject: string;
  status: "BROUILLON" | "EN_INSTRUCTION" | "REMIS";
  filedOn: string;
  submittedOn?: string | null;
}

export interface FakeLegacy {
  server: Server;
  url: string;
  requests: { method: string; url: string; body: string }[];
  close(): Promise<void>;
}

const LOCKS = {
  BROUILLON: { applicant: false, subject: false },
  EN_INSTRUCTION: { applicant: true, subject: false },
  REMIS: { applicant: true, subject: true },
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json;charset=UTF-8" });
  res.end(JSON.stringify(body));
}

function dossierJson(row: Row) {
  return {
    number: row.number,
    applicant: row.applicant,
    subject: row.subject,
    status: row.status,
    filedOn: row.filedOn,
    submittedOn: row.submittedOn ?? null,
  };
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export async function startFakeLegacy(port = 0, frozenDate = "2025-11-03"): Promise<FakeLegacy> {
  const file = join(process.cwd(), "tests", "fixtures", "dossiers.json");
  const rows: Row[] = (JSON.parse(readFileSync(file, "utf8")) as { dossiers: Row[] }).dossiers;
  const requests: FakeLegacy["requests"] = [];

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const body = await readBody(req);
    requests.push({ method: req.method ?? "", url: req.url ?? "", body });
    const path = url.pathname;
    if (!path.startsWith("/api/")) return json(res, 404, { error: "Unknown endpoint" });
    const sub = path.slice(4);

    if (req.method === "GET" && sub === "/dossiers") {
      const p = (name: string) => url.searchParams.get(name) || null;
      const isoOrNull = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
      const number = p("number");
      const applicant = p("applicant");
      const status = p("status");
      const from = isoOrNull(p("filedFrom"));
      const to = isoOrNull(p("filedTo"));
      const found = rows
        .filter((r) => (number === null || r.number === number))
        .filter((r) => applicant === null || r.applicant.toLowerCase().includes(applicant.toLowerCase()))
        .filter((r) => status === null || !(status in LOCKS) || r.status === status)
        .filter((r) => from === null || r.filedOn >= from)
        .filter((r) => to === null || r.filedOn <= to)
        .sort((a, b) => a.number.localeCompare(b.number));
      return json(res, 200, { dossiers: found.map(dossierJson) });
    }

    const match = /^\/dossiers\/([^/]+)(\/remise)?$/.exec(sub);
    if (!match) return json(res, 404, { error: "Unknown endpoint" });
    const row = rows.find((r) => r.number === decodeURIComponent(match[1] ?? ""));
    if (!row) return json(res, 404, { error: `Unknown dossier ${match[1]}` });

    if (req.method === "GET" && !match[2]) return json(res, 200, dossierJson(row));
    if (req.method === "PUT" && !match[2]) {
      let data: { applicant?: unknown; subject?: unknown };
      try {
        data = JSON.parse(body);
      } catch {
        return json(res, 400, { error: "Body is not JSON" });
      }
      if (typeof data.applicant !== "string" || typeof data.subject !== "string") {
        return json(res, 400, { error: "Body must be an object with string fields applicant and subject" });
      }
      const lock = LOCKS[row.status];
      if (lock.applicant && row.applicant !== data.applicant) return json(res, 409, { error: "Field applicant is locked" });
      if (lock.subject && row.subject !== data.subject) return json(res, 409, { error: "Field subject is locked" });
      row.applicant = data.applicant;
      row.subject = data.subject;
      return json(res, 200, dossierJson(row));
    }
    if (req.method === "POST" && match[2]) {
      if (row.status !== "EN_INSTRUCTION") return json(res, 409, { error: "cannot be submitted" });
      row.status = "REMIS";
      row.submittedOn = frozenDate;
      return json(res, 200, dossierJson(row));
    }
    return json(res, 405, { error: "Method not allowed" });
  });

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export interface FakeArchive {
  url: string;
  requests: string[];
  close(): Promise<void>;
}

/** Doublure du service d'archivage : `/accuse-de-remise?jeton=&numero=`. */
export async function startFakeArchive(token: string, port = 0): Promise<FakeArchive> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? "");
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== "/accuse-de-remise") {
      res.writeHead(404).end();
      return;
    }
    if (url.searchParams.get("jeton") !== token) {
      res.writeHead(403).end("jeton refusé");
      return;
    }
    const body = `Accusé de remise du dossier ${url.searchParams.get("numero")}`;
    res.writeHead(200, { "content-type": "text/plain; charset=UTF-8", "content-length": Buffer.byteLength(body) });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
