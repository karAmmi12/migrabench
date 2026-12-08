// Faux services pour les tests : l'API interne de l'application actuelle
// (mêmes règles que InternalApiServlet / DossierService) et le service d'archivage.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const DATA = JSON.parse(
  readFileSync(new URL("./dossiers.json", import.meta.url), "utf8"),
).dossiers;

const LOCKS = {
  BROUILLON: [false, false],
  EN_INSTRUCTION: [true, false],
  REMIS: [true, true],
};

export function startLegacy(frozenDate = "2026-03-02") {
  const dossiers = DATA.map((d) => ({ submittedOn: null, ...d }));
  const calls = [];
  const send = (res, status, json) => {
    res.writeHead(status, { "Content-Type": "application/json;charset=UTF-8" });
    res.end(JSON.stringify(json));
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    calls.push(`${req.method} ${url.pathname}${url.search}`);
    const path = url.pathname.replace(/^\/api/, "");
    if (req.method === "GET" && path === "/dossiers") {
      const q = (n) => url.searchParams.get(n) || null;
      const iso = (n) => (/^\d{4}-\d{2}-\d{2}$/.test(q(n) ?? "") ? q(n) : null);
      const status = LOCKS[q("status")] ? q("status") : null;
      const found = dossiers
        .filter((d) => (q("number") === null || q("number") === d.number)
          && (q("applicant") === null || d.applicant.toLowerCase().includes(q("applicant").toLowerCase()))
          && (status === null || d.status === status)
          && (iso("filedFrom") === null || d.filedOn >= iso("filedFrom"))
          && (iso("filedTo") === null || d.filedOn <= iso("filedTo")))
        .sort((a, b) => (a.number < b.number ? -1 : 1));
      return send(res, 200, { dossiers: found });
    }
    const m = /^\/dossiers\/([^/]+)(\/remise)?$/.exec(path);
    if (!m) return send(res, 404, { error: "Unknown endpoint" });
    const index = dossiers.findIndex((d) => d.number === decodeURIComponent(m[1]));
    if (index < 0) return send(res, 404, { error: `Unknown dossier ${m[1]}` });
    const current = dossiers[index];
    if (req.method === "GET" && !m[2]) return send(res, 200, current);
    if (req.method === "PUT" && !m[2]) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const [aLocked, sLocked] = LOCKS[current.status];
      if (aLocked && current.applicant !== body.applicant) return send(res, 409, { error: "Field applicant is locked" });
      if (sLocked && current.subject !== body.subject) return send(res, 409, { error: "Field subject is locked" });
      dossiers[index] = { ...current, applicant: body.applicant, subject: body.subject };
      return send(res, 200, dossiers[index]);
    }
    if (req.method === "POST" && m[2]) {
      if (current.status !== "EN_INSTRUCTION") return send(res, 409, { error: "cannot be submitted" });
      dossiers[index] = { ...current, status: "REMIS", submittedOn: frozenDate };
      return send(res, 200, dossiers[index]);
    }
    return send(res, 405, { error: "method" });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

export function startArchive(token) {
  const calls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    calls.push(req.url);
    if (url.pathname !== "/accuse-de-remise" || url.searchParams.get("jeton") !== token) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (url.searchParams.get("numero") === "D-0004") {
      res.writeHead(404).end("none");
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="accuse-${url.searchParams.get("numero")}.pdf"`,
    });
    res.end(`%PDF-fake ${url.searchParams.get("numero")}`);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () =>
    resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}
