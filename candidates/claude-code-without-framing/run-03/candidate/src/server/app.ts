import { Readable } from "node:stream";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { authenticate, REALM, type Identity } from "./auth.js";
import { stripTrailingSlashes, type Config } from "./config.js";
import { assertSameOrigin, HttpError, readJsonBody, sendJson, sendText } from "./http-util.js";
import {
  ConflictError,
  LegacyClient,
  NotFoundError,
  UpstreamError,
  type Dossier,
} from "./legacy.js";
import { sendClientFile } from "./static.js";
import { toIsoDate, validateDossier, validateSearch } from "./validation.js";

/** Adresses des écrans, conservées de l'application actuelle (favoris, habitudes). */
const SCREEN_PATHS = new Set(["/", "/index.jsp", "/recherche.do", "/rechercher.do", "/fiche.do", "/remise.do"]);

const STATUSES = new Set(["BROUILLON", "EN_INSTRUCTION", "REMIS"]);

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

export interface AppOptions {
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}

export function createApp(config: Config, options: AppOptions = {}): Server {
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? ((line: string) => console.log(line));
  const legacy = new LegacyClient(config.legacyApiUrl, fetchImpl);

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    const auth = authenticate(config.users, req.headers.authorization);
    if (auth.kind === "unauthenticated") {
      sendText(res, 401, "Authentification requise", {
        "www-authenticate": `Basic realm="${REALM}", charset="UTF-8"`,
      });
      return;
    }
    if (auth.kind === "forbidden") {
      sendText(res, 403, "Accès refusé");
      return;
    }
    const who = auth.identity;
    const method = req.method ?? "GET";

    if (path.startsWith("/api/") || path === "/accuse-de-remise") {
      if (path === "/accuse-de-remise") {
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "Méthode non permise");
        await receipt(url, res);
        return;
      }
      await api(req, res, url, who);
      return;
    }

    if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "Méthode non permise");
    if (SCREEN_PATHS.has(path)) {
      if (!(await sendClientFile(res, config.clientDir, "index.html", { immutable: false }))) {
        throw new Error("Front non construit");
      }
      return;
    }
    let relative: string;
    try {
      relative = decodeURIComponent(path).replace(/^\/+/, "");
    } catch {
      throw new HttpError(404, "Introuvable");
    }
    if (relative !== "index.html" && relative !== "") {
      if (await sendClientFile(res, config.clientDir, relative, { immutable: relative.startsWith("assets/") })) {
        return;
      }
    }
    throw new HttpError(404, "Introuvable");
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL, who: Identity): Promise<void> {
    const method = req.method ?? "GET";
    const segments = url.pathname.split("/").slice(2).map(decodeSegment); // après /api
    if (segments[0] !== "dossiers" || segments.length > 3) throw new HttpError(404, "Introuvable");

    // /api/dossiers
    if (segments.length === 1) {
      if (method !== "GET") throw new HttpError(405, "Méthode non permise");
      const q = (name: string): string => url.searchParams.get(name) ?? "";
      const input = {
        number: q("number"),
        applicant: q("applicant"),
        status: q("status"),
        filedFrom: q("filedFrom"),
        filedTo: q("filedTo"),
      };
      const errors = validateSearch(input);
      if (errors.length > 0) {
        sendJson(res, 422, { errors });
        return;
      }
      const dossiers = await legacy.search({
        number: input.number,
        applicant: input.applicant,
        status: STATUSES.has(input.status) ? input.status : null,
        filedFrom: toIsoDate(input.filedFrom),
        filedTo: toIsoDate(input.filedTo),
      });
      sendJson(res, 200, { dossiers });
      return;
    }

    const number = segments[1] ?? "";

    // /api/dossiers/:number
    if (segments.length === 2) {
      if (method === "GET") {
        sendJson(res, 200, { dossier: await legacy.read(number), role: who.role });
        return;
      }
      if (method === "PUT") {
        assertSameOrigin(req);
        const body = await readJsonBody(req);
        const fields = body as { applicant?: unknown; subject?: unknown } | null;
        if (!fields || typeof fields.applicant !== "string" || typeof fields.subject !== "string") {
          throw new HttpError(400, "Le corps doit avoir les champs texte applicant et subject");
        }
        const errors = validateDossier({ applicant: fields.applicant, subject: fields.subject });
        if (errors.length > 0) {
          // Comme la fiche actuelle : la saisie reste, seul le statut est relu.
          sendJson(res, 422, { errors, dossier: await legacy.read(number) });
          return;
        }
        sendJson(res, 200, { dossier: await legacy.update(number, fields.applicant, fields.subject), role: who.role });
        return;
      }
      throw new HttpError(405, "Méthode non permise");
    }

    // /api/dossiers/:number/remise
    if (segments[2] !== "remise") throw new HttpError(404, "Introuvable");
    if (method !== "POST") throw new HttpError(405, "Méthode non permise");
    assertSameOrigin(req);
    await readJsonBody(req);
    // L'API interne ignore l'identité : la remise réservée aux instructeurs se garde ici.
    if (who.role !== "instructeur") throw new HttpError(403, "Remise réservée aux instructeurs");
    sendJson(res, 200, { dossier: await legacy.submit(number), role: who.role });
  }

  /**
   * Accusé de remise : le service d'archivage n'est pas joignable depuis le
   * navigateur et son jeton ne doit jamais lui parvenir. La couche serveur
   * relaie donc le document, pour un dossier remis seulement.
   */
  async function receipt(url: URL, res: ServerResponse): Promise<void> {
    const number = url.searchParams.get("numero") ?? "";
    let dossier: Dossier;
    try {
      dossier = await legacy.read(number);
    } catch (error) {
      if (error instanceof NotFoundError) throw new HttpError(404, "Dossier inconnu");
      throw error;
    }
    if (dossier.status !== "REMIS") throw new HttpError(404, "Aucun accusé de remise pour ce dossier");

    const target = new URL(`${stripTrailingSlashes(config.archiveUrl)}/accuse-de-remise`);
    target.searchParams.set("jeton", config.archiveToken);
    target.searchParams.set("numero", dossier.number);
    let upstream: Response;
    try {
      upstream = await fetchImpl(target, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new HttpError(502, "Service d'archivage injoignable");
    }
    if (upstream.status === 404) {
      await upstream.body?.cancel();
      throw new HttpError(404, "Accusé de remise introuvable");
    }
    if (upstream.status !== 200 || !upstream.body) {
      await upstream.body?.cancel();
      throw new HttpError(502, "Service d'archivage indisponible");
    }
    const headers: Record<string, string> = {
      "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": "private, no-store",
    };
    const disposition = upstream.headers.get("content-disposition");
    if (disposition) headers["content-disposition"] = disposition;
    const length = upstream.headers.get("content-length");
    if (length && /^\d+$/.test(length) && !upstream.headers.get("content-encoding")) headers["content-length"] = length;
    res.writeHead(200, headers);
    const stream = Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  }

  return createServer((req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    res.on("finish", () => log(`${req.method} ${req.url?.split("?")[0]} ${res.statusCode}`));
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
      } else if (error instanceof NotFoundError) {
        sendJson(res, 404, { error: "Dossier inconnu" });
      } else if (error instanceof ConflictError) {
        sendJson(res, 409, { error: "Refusé : le statut du dossier ne le permet pas" });
      } else if (error instanceof UpstreamError) {
        sendJson(res, 502, { error: "Le service des dossiers est indisponible" });
      } else {
        log(`Erreur interne : ${error instanceof Error ? error.message : String(error)}`);
        sendJson(res, 500, { error: "Erreur interne" });
      }
    });
  });
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(404, "Introuvable");
  }
}

