// La passerelle du banc (#236 ; revue de conception validée par Karim le
// 04/12, points A1 à A3, corrigée : générique, une liste d'autorisations par
// outil). Le conteneur de l'agent est sur un réseau Docker interne, sans route
// sortante ; la passerelle, dans son propre conteneur, est son seul chemin :
//
// - des tunnels (`CONNECT`) vers les seuls hôtes de la liste (registre npm,
//   API d'un modèle distant) ;
// - pour un modèle servi en HTTP (Ollama), les seules routes déclarées, et
//   pour `POST /v1/responses` le seul modèle et le seul effort déclarés, plus
//   les modèles annexes : par le port d'Ollama, sans authentification,
//   l'agent pourrait sinon supprimer le modèle, en télécharger un autre ou en
//   appeler un hébergé ailleurs.
//
// Le corps relayé à `POST /v1/responses` est réécrit depuis l'objet contrôlé,
// et ses champs sont d'une liste fermée : un serveur qui lit les noms sans la
// casse prendrait sinon `Model` à la place de `model` (revue de spec de #236).
//
// Chaque tentative, acceptée ou refusée, fait une ligne JSON sur la sortie de
// ce conteneur, hors de portée de l'agent : sans le contenu des messages.
// L'effort `default` laisse passer tout effort.
//
// Sans dépendance : le fichier seul est copié dans l'image.
import { createServer, type IncomingMessage, request as httpRequest, type Server, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";

export interface ModelRules {
  // Adresse du serveur de modèle, vue de la passerelle.
  upstream: string;
  name: string;
  annex: string[];
  effort: string;
  // « MÉTHODE /chemin », à l'identique.
  routes: string[];
}

export interface GatewayRules {
  // Cibles de tunnel autorisées, « hôte:port ».
  connect: string[];
  model?: ModelRules;
}

export type GatewayEntry =
  | { kind: "started"; at: string; rules: GatewayRules }
  | { kind: "connect"; at: string; target: string; allowed: boolean; error?: string }
  | {
      kind: "request";
      at: string;
      method: string;
      path: string;
      model?: string;
      effort?: string;
      allowed: boolean;
      refusal?: string;
      status: number;
      // Le serveur a rendu une réponse entière.
      completed: boolean;
      // Usage tel que le serveur le rend, et modèle qu'il nomme.
      usage?: unknown;
      served?: string;
      durationMs: number;
      upstreamError?: string;
    };

type Log = (entry: GatewayEntry) => void;

// Corps d'une requête au modèle : le prompt entier y passe.
const MAX_BODY = 16 * 1024 * 1024;
const RESPONSES = "/v1/responses";
// Champs relayés : ceux que Codex 0.174.0 envoie (sonde du 04/12) et ceux de
// l'API Responses qui ne changent ni le modèle ni l'effort. `think` et
// `options`, propres à Ollama, n'y sont pas.
const FIELDS = new Set(["model", "input", "instructions", "stream", "tools", "tool_choice", "parallel_tool_calls", "reasoning", "store", "include", "prompt_cache_key", "client_metadata", "text", "max_output_tokens", "temperature", "top_p", "service_tier", "metadata"]);
const REASONING_FIELDS = new Set(["effort", "summary"]);
// Bornes du journal : l'agent n'y écrit ni sans fin ni de longues chaînes.
const SHOWN = 200;
const MAX_REFUSALS = 1_000;

const now = () => new Date().toISOString();

function body(incoming: IncomingMessage): Promise<Buffer | undefined> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0;
    incoming.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    incoming.on("end", () => done(size <= MAX_BODY ? Buffer.concat(chunks) : undefined));
    incoming.on("error", () => done(undefined));
  });
}

const record = (value: unknown): Record<string, unknown> | undefined => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);

function parsed(text: string): Record<string, unknown> | undefined {
  try {
    return record(JSON.parse(text));
  } catch {
    return undefined;
  }
}

interface Asked {
  model?: string;
  effort?: string;
  refusal?: string;
  // Corps à relayer, réécrit.
  forwarded?: Buffer;
}

const shown = (value: string) => (value.length > SHOWN ? `${value.slice(0, SHOWN)}…` : value);

// Ce qu'une requête demande au modèle, et pourquoi elle est refusée.
function asked(rules: ModelRules, content: Buffer | undefined): Asked {
  const request = content === undefined ? undefined : parsed(content.toString("utf8"));
  if (request === undefined) return { refusal: "the body is not a JSON object of a readable size" };
  const model = typeof request["model"] === "string" ? request["model"] : undefined;
  const effort = record(request["reasoning"])?.["effort"];
  const found: Asked = { ...(model === undefined ? {} : { model: shown(model) }), ...(typeof effort === "string" ? { effort: shown(effort) } : {}) };
  const reasoning = request["reasoning"] === undefined || request["reasoning"] === null ? [] : Object.keys(record(request["reasoning"]) ?? { "(not an object)": 0 }).map((key) => [key, `reasoning.${key}`, REASONING_FIELDS] as const);
  const unknown = [...Object.keys(request).map((key) => [key, key, FIELDS] as const), ...reasoning].find(([key, , allowed]) => !allowed.has(key));
  if (unknown !== undefined) return { ...found, refusal: `field ${shown(unknown[1])} is not relayed` };
  if (model !== rules.name && !rules.annex.includes(model ?? "")) return { ...found, refusal: `model ${shown(String(model))} is neither ${rules.name} nor a declared annex model` };
  if (model === rules.name && rules.effort !== "default" && effort !== rules.effort) return { ...found, refusal: `effort ${shown(String(effort))} is not the declared ${rules.effort}` };
  return { ...found, forwarded: Buffer.from(JSON.stringify(request)) };
}

// Usage et modèle de la réponse : le dernier événement `response.completed`
// d'un flux, ou l'objet d'une réponse simple.
function responseOf(text: string): { completed: boolean; usage?: unknown; served?: string } {
  const events = text.split("\n").flatMap((line) => (line.startsWith("data:") ? [parsed(line.slice(5).trim())] : []));
  const streamed = events.filter((event) => event?.["type"] === "response.completed").at(-1);
  const response = streamed === undefined ? (events.length === 0 ? parsed(text) : undefined) : record(streamed["response"]);
  if (response === undefined) return { completed: false };
  const served = response["model"];
  return { completed: true, ...(response["usage"] === undefined ? {} : { usage: response["usage"] }), ...(typeof served === "string" ? { served: shown(served) } : {}) };
}

async function relay(rules: GatewayRules, log: Log, incoming: IncomingMessage, answer: ServerResponse): Promise<void> {
  const startedAt = Date.now();
  const at = now();
  const method = incoming.method ?? "";
  const path = incoming.url ?? "";
  const received = await body(incoming);
  const model = rules.model;
  const routed = model?.routes.includes(`${method} ${path}`) === true;
  const wanted: Asked = !routed ? { refusal: `route ${method} ${path} is not allowed` } : path === RESPONSES ? asked(model as ModelRules, received) : {};
  const content = path === RESPONSES ? wanted.forwarded : received;
  const done = (rest: { status: number; completed: boolean; usage?: unknown; served?: string; upstreamError?: string }) =>
    log({ kind: "request", at, method: shown(method), path: shown(path), ...(wanted.model === undefined ? {} : { model: wanted.model }), ...(wanted.effort === undefined ? {} : { effort: wanted.effort }), allowed: wanted.refusal === undefined, ...(wanted.refusal === undefined ? {} : { refusal: wanted.refusal }), ...rest, durationMs: Date.now() - startedAt });
  if (wanted.refusal !== undefined) {
    answer.writeHead(403, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: `refused by the bench gateway: ${wanted.refusal}` } }));
    done({ status: 403, completed: false });
    return;
  }
  const target = new URL(path, (model as ModelRules).upstream);
  let logged = false;
  const once = (rest: Parameters<typeof done>[0]) => {
    if (!logged) done(rest);
    logged = true;
  };
  const sent = httpRequest(target, { method, headers: { "content-type": "application/json", ...(content === undefined ? {} : { "content-length": String(content.length) }) } }, (response) => {
    const status = response.statusCode ?? 502;
    answer.writeHead(status, { "content-type": response.headers["content-type"] ?? "application/json" });
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      answer.write(chunk);
    });
    response.on("end", () => {
      const read = path === RESPONSES ? responseOf(Buffer.concat(chunks).toString("utf8")) : { completed: true };
      once({ status, ...read, completed: status === 200 && read.completed });
      answer.end();
    });
    response.on("error", (error) => {
      once({ status, completed: false, upstreamError: error.message });
      answer.destroy();
    });
  });
  sent.on("error", (error) => {
    once({ status: 502, completed: false, upstreamError: error.message });
    if (!answer.headersSent) answer.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "the model server does not answer the bench gateway" } }));
    else answer.destroy();
  });
  // L'agent abandonne sa requête : celle du serveur est abandonnée aussi.
  answer.on("close", () => {
    if (!answer.writableFinished) {
      once({ status: answer.statusCode, completed: false });
      sent.destroy();
    }
  });
  sent.end(content);
}

export function startGateway(rules: GatewayRules, write: Log, port: number, host: string): Server {
  let refusals = 0;
  const log: Log = (entry) => {
    const refused = (entry.kind === "request" || entry.kind === "connect") && !entry.allowed;
    if (refused && ++refusals > MAX_REFUSALS) return;
    write(entry);
  };
  const server = createServer((incoming, answer) => void relay(rules, log, incoming, answer));
  server.on("connect", (incoming: IncomingMessage, socket, head: Buffer) => {
    const target = incoming.url ?? "";
    const at = now();
    socket.on("error", () => undefined);
    if (!rules.connect.includes(target)) {
      log({ kind: "connect", at, target: shown(target), allowed: false });
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    const separator = target.lastIndexOf(":");
    let opened = false;
    const remote = connect(Number(target.slice(separator + 1)), target.slice(0, separator), () => {
      opened = true;
      log({ kind: "connect", at, target, allowed: true });
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      remote.write(head);
      remote.pipe(socket);
      socket.pipe(remote);
    });
    remote.on("error", (error) => {
      if (!opened) {
        log({ kind: "connect", at, target, allowed: true, error: error.message });
        socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n");
      } else socket.destroy();
    });
    socket.on("close", () => remote.destroy());
  });
  // Un flux de réponse d'un modèle local dure des minutes.
  server.requestTimeout = 0;
  server.listen(port, host);
  return server;
}

export const GATEWAY_PORT = 8080;
// Son nom sur le réseau interne, et son image.
export const GATEWAY_HOST = "gateway";
export const GATEWAY_IMAGE = "migrabench-gateway";
export const RULES_VARIABLE = "GATEWAY_RULES";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rules = JSON.parse(process.env[RULES_VARIABLE] ?? "") as GatewayRules;
  const log: Log = (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`);
  startGateway(rules, log, GATEWAY_PORT, "0.0.0.0").on("listening", () => log({ kind: "started", at: now(), rules }));
  process.on("SIGTERM", () => process.exit(0));
}
