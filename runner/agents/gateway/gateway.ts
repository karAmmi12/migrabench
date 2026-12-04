// La passerelle du banc (#236 ; revue de conception validée par Karim le
// 04/12, points A1 à A3, corrigée : générique, une liste d'autorisations par
// outil). Le conteneur de l'agent est sur un réseau Docker interne, sans route
// sortante ; la passerelle, dans son propre conteneur, est son seul chemin :
//
// - des tunnels (`CONNECT`) vers les seuls hôtes de la liste (registre npm ;
//   pour Codex en accès distant, encore l'API du modèle) ;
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
// Pour un modèle distant, un relais (#256, revue de conception validée par
// Karim le 04/12) : l'outil parle HTTP à la passerelle, qui parle HTTPS au
// fournisseur. Aucun tunnel n'est ouvert vers l'API de ce modèle (A1), sinon
// l'agent contournerait le contrôle. La passerelle pose elle-même le secret
// de l'accès déclaré, lu dans son environnement, que l'agent n'atteint pas
// (A5) ; elle ne relaie que les routes des messages, le modèle déclaré et les
// annexes (B2), l'effort déclaré quand la requête le montre (C2, C3), des
// champs d'une liste fermée (A3) et les seuls outils exécutés par le client
// (A4). Le modèle que nomme la réponse du fournisseur est relevé (B3).
//
// Chaque tentative, acceptée ou refusée, fait une ligne JSON sur la sortie de
// ce conteneur, hors de portée de l'agent : sans le contenu des messages ni
// les en-têtes. L'effort `default` laisse passer tout effort.
//
// Sans dépendance : le fichier seul est copié dans l'image.
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, request as httpRequest, type Server, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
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

export interface RelayRules {
  api: "anthropic" | "gemini" | "openai";
  // Adresse de l'API du fournisseur.
  upstream: string;
  name: string;
  annex: string[];
  effort: string;
  // Le secret de l'accès déclaré : la variable de l'environnement de la
  // passerelle qui le porte, et l'en-tête où elle le pose.
  credential: { variable: string; header: "authorization" | "x-api-key" | "x-goog-api-key" };
}

export interface GatewayRules {
  // Cibles de tunnel autorisées, « hôte:port ».
  connect: string[];
  // Un seul des deux : un modèle servi en HTTP, ou une API distante relayée.
  model?: ModelRules;
  relay?: RelayRules;
}

export type GatewayEntry =
  | { kind: "started"; at: string; rules: GatewayRules }
  | { kind: "connect"; at: string; target: string; allowed: boolean; error?: string }
  // Les refus de cette sorte ne sont plus écrits à partir d'ici.
  | { kind: "truncated"; at: string; of: "request" | "connect" }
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
const MAX_BODY = 64 * 1024 * 1024;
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

// Une valeur de l'agent, pour un message de refus : `String` d'un objet qui
// redéfinit `toString` lève (revue de spec de #256).
const named = (value: unknown) => shown(typeof value === "string" || value === undefined || typeof value === "number" ? String(value) : (JSON.stringify(value)?.slice(0, SHOWN) ?? typeof value));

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
  if (model !== rules.name && !rules.annex.includes(model ?? "")) return { ...found, refusal: `model ${named(model)} is neither ${rules.name} nor a declared annex model` };
  if (model === rules.name && rules.effort !== "default" && effort !== rules.effort) return { ...found, refusal: `effort ${named(effort)} is not the declared ${rules.effort}` };
  return { ...found, forwarded: Buffer.from(JSON.stringify(request)) };
}

// Usage et modèle de la réponse : le dernier événement `response.completed`
// d'un flux, ou l'objet d'une réponse simple.
function responseOf(text: string): { completed: boolean; usage?: unknown; served?: string } {
  const events = text.split("\n").flatMap((line) => (line.startsWith("data:") ? [parsed(line.slice(5).trim())] : []));
  const streamed = events.filter((event) => event?.["type"] === "response.completed").at(-1);
  const response = streamed === undefined ? (events.length === 0 ? parsed(text) : undefined) : record(streamed["response"]);
  // Le modèle se relève même d'un flux coupé ou incomplet : un autre modèle
  // nommé n'échappe pas à la substitution (revue de spec de #256).
  const served = (response === undefined ? events.map((event) => record(event?.["response"])?.["model"]) : [response["model"]]).filter((model) => typeof model === "string").at(-1);
  const model = typeof served === "string" ? { served: shown(served) } : {};
  if (response === undefined) return { completed: false, ...model };
  return { completed: true, ...(response["usage"] === undefined ? {} : { usage: response["usage"] }), ...model };
}

// API d'Anthropic. Routes et champs que Claude Code 2.1.332 envoie (sonde du
// 04/12, commit 6e268ca), et ceux de l'API des messages qui ne changent ni le
// modèle ni l'effort et ne donnent aucun outil exécuté chez le fournisseur.
const MESSAGES = "/v1/messages";
const MESSAGE_ROUTES = [MESSAGES, `${MESSAGES}?beta=true`, `${MESSAGES}/count_tokens`, `${MESSAGES}/count_tokens?beta=true`].map((path) => `POST ${path}`);
const MESSAGE_FIELDS = new Set(["model", "messages", "system", "tools", "tool_choice", "metadata", "max_tokens", "thinking", "context_management", "output_config", "stream", "temperature", "top_p", "top_k", "stop_sequences", "service_tier"]);
const OUTPUT_FIELDS = new Set(["effort", "format"]);
const THINKING_FIELDS = new Set(["type", "budget_tokens", "display"]);
// En-têtes relayés vers le fournisseur : aucun en-tête d'accès de l'agent.
const SENT_HEADERS = /^(content-type|accept|user-agent|anthropic-version|anthropic-beta|anthropic-dangerous-direct-browser-access|x-app|x-claude-code-session-id|x-stainless-[a-z-]+)$/;
// En-têtes rendus à l'outil : ses limites d'usage s'y lisent.
const RETURNED_HEADERS = /^(content-type|request-id|retry-after|anthropic-[a-z0-9-]+)$/;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// Un champ hors de la liste fermée d'un objet de la requête, ou son nom si
// l'objet n'en est pas un.
function unknownField(value: unknown, name: string, allowed: ReadonlySet<string>): string | undefined {
  if (value === undefined || value === null) return undefined;
  const object = record(value);
  if (object === undefined) return name;
  const key = Object.keys(object).find((found) => !allowed.has(found));
  return key === undefined ? undefined : `${name}.${key}`;
}

// A4 : un outil sans type, ou `custom`, est exécuté par le client ; tout
// autre type est exécuté chez le fournisseur.
function providerTool(tools: unknown): string | undefined {
  if (tools === undefined) return undefined;
  if (!Array.isArray(tools)) return "tools are not a list";
  for (const tool of tools) {
    const object = record(tool);
    if (object === undefined) return "a tool is not an object";
    const disguised = Object.keys(object).find((key) => key !== "type" && key.toLowerCase() === "type");
    if (disguised !== undefined) return `tool field ${shown(disguised)} is not relayed`;
    const type = object["type"];
    if (type !== undefined && type !== "custom") return `tool ${named(type)} is run by the provider`;
  }
  return undefined;
}

// Un type daté est celui d'un outil : aucun bloc de contenu n'en porte. Dans
// un message, il déclare donc un outil hors de `tools`, connu ou non du banc.
const DATED_TYPE = /_\d{8}$/;

// A4 : un contenu que le fournisseur irait chercher à une adresse, ou un outil
// du fournisseur déclaré dans un message. Les blocs sont lus à toute
// profondeur (un document fait de blocs), sauf les arguments d'un outil, qui
// sont libres.
function refusedContent(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = refusedContent(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const object = record(value);
  if (object === undefined) return undefined;
  const type = object["type"];
  if (typeof type === "string" && DATED_TYPE.test(type)) return `tool ${shown(type)} is run by the provider`;
  if (record(object["source"])?.["type"] === "url") return "a content block names a URL the provider would fetch";
  return refusedContent(Object.entries(object).flatMap(([key, item]) => (type === "tool_use" && key === "input" ? [] : [item])));
}

function askedOfAnthropic(rules: RelayRules, content: Buffer | undefined): Asked {
  const request = content === undefined ? undefined : parsed(content.toString("utf8"));
  if (request === undefined) return { refusal: "the body is not a JSON object of a readable size" };
  const model = typeof request["model"] === "string" ? request["model"] : undefined;
  const effort = record(request["output_config"])?.["effort"];
  const found: Asked = { ...(model === undefined ? {} : { model: shown(model) }), ...(typeof effort === "string" ? { effort: shown(effort) } : {}) };
  const refused = (refusal: string): Asked => ({ ...found, refusal });
  const field = Object.keys(request).find((key) => !MESSAGE_FIELDS.has(key)) ?? unknownField(request["output_config"], "output_config", OUTPUT_FIELDS) ?? unknownField(request["thinking"], "thinking", THINKING_FIELDS);
  if (field !== undefined) return refused(`field ${shown(field)} is not relayed`);
  if (model !== rules.name && !rules.annex.includes(model ?? "")) return refused(`model ${named(model)} is neither ${rules.name} nor a declared annex model`);
  // C2, C3 : l'effort et le budget de réflexion ne se jugent que sur le
  // modèle déclaré ; une requête qui n'en montre pas passe.
  if (model === rules.name && rules.effort !== "default") {
    if (effort !== undefined && effort !== rules.effort) return refused(`effort ${named(effort)} is not the declared ${rules.effort}`);
    if (record(request["thinking"])?.["budget_tokens"] !== undefined) return refused(`a thinking budget would replace the declared effort ${rules.effort}`);
  }
  const tool = providerTool(request["tools"]);
  if (tool !== undefined) return refused(tool);
  const inside = refusedContent([request["system"], request["messages"]]);
  if (inside !== undefined) return refused(inside);
  return { ...found, forwarded: Buffer.from(JSON.stringify(request)) };
}

// API Gemini, pour Antigravity CLI. Le modèle est dans le chemin, sans le
// suffixe d'effort du slug de l'outil (sonde de #235) ; la réflexion dans
// `generationConfig.thinkingConfig`. Champs : ceux que 1.5.24 envoie (sonde
// du 04/12) et ceux de l'API qui ne changent ni le modèle ni la réflexion.
// L'orthographe à soulignés, que Google accepte aussi, n'est d'aucune liste.
const GEMINI_ROUTE = /^\/v1beta\/models\/([A-Za-z0-9._-]+):(streamGenerateContent\?alt=sse|generateContent|countTokens)$/;
const GEMINI_FIELDS = new Set(["contents", "generationConfig", "systemInstruction", "tools", "toolConfig", "safetySettings"]);
const GENERATION_FIELDS = new Set(["maxOutputTokens", "thinkingConfig", "temperature", "topP", "topK", "candidateCount", "stopSequences", "responseMimeType", "responseSchema", "responseJsonSchema", "seed", "presencePenalty", "frequencyPenalty"]);
const GEMINI_THINKING_FIELDS = new Set(["includeThoughts", "thinkingLevel", "thinkingBudget"]);
// En-têtes relayés vers Google.
const GEMINI_SENT_HEADERS = /^(content-type|accept|user-agent|x-goog-api-client)$/;
const GEMINI_RETURNED_HEADERS = /^(content-type|retry-after)$/;

// A4 : seules les fonctions déclarées sont exécutées par le client.
function googleTool(tools: unknown): string | undefined {
  if (tools === undefined) return undefined;
  if (!Array.isArray(tools)) return "tools are not a list";
  for (const tool of tools) {
    const object = record(tool);
    if (object === undefined) return "a tool is not an object";
    const other = Object.keys(object).find((key) => key !== "functionDeclarations");
    if (other !== undefined) return `tool ${shown(other)} is run by Google`;
  }
  return undefined;
}

// A4 : un fichier que Google irait chercher, dans un contenu ou dans la
// réponse d'une fonction. Un contenu, une partie ou `parts` d'une autre forme
// ne se lit pas, et se refuse : Google pourrait l'accepter (relecture ciblée
// de #256). Les arguments d'une fonction sont libres.
function refusedPart(content: unknown): string | undefined {
  if (content === undefined) return undefined;
  const object = record(content);
  if (object === undefined) return "a content is not an object";
  const parts = object["parts"];
  if (parts === undefined) return undefined;
  if (!Array.isArray(parts)) return "parts are not a list";
  for (const item of parts) {
    const part = record(item);
    if (part === undefined) return "a part is not an object";
    if ("fileData" in part || "file_data" in part) return "a part names a URL Google would fetch";
    const found = refusedPart(part["functionResponse"]) ?? refusedPart(part["function_response"]);
    if (found !== undefined) return found;
  }
  return undefined;
}

function askedOfGemini(rules: RelayRules, model: string, content: Buffer | undefined): Asked {
  const request = content === undefined ? undefined : parsed(content.toString("utf8"));
  if (request === undefined) return { model: shown(model), refusal: "the body is not a JSON object of a readable size" };
  const generation = record(request["generationConfig"]);
  const thinking = record(generation?.["thinkingConfig"]);
  const level = thinking?.["thinkingLevel"];
  // Comparé à la déclaration en minuscules (C1) : `HIGH` est `high`.
  const effort = typeof level === "string" ? level.toLowerCase() : undefined;
  const found: Asked = { model: shown(model), ...(effort === undefined ? {} : { effort: shown(effort) }) };
  const refused = (refusal: string): Asked => ({ ...found, refusal });
  // Un niveau qui n'est pas une chaîne (une énumération en nombre) ne se
  // compare pas à la déclaration (revue de spec de #256).
  if (thinking !== undefined && "thinkingLevel" in thinking && typeof level !== "string") return refused(`effort ${named(level)} is not a level the gateway can compare`);
  if (request["contents"] !== undefined && !Array.isArray(request["contents"])) return refused("contents are not a list");
  const part = [request["systemInstruction"], ...list(request["contents"])].map(refusedPart).find((found) => found !== undefined);
  if (part !== undefined) return refused(part);
  const field = Object.keys(request).find((key) => !GEMINI_FIELDS.has(key)) ?? unknownField(request["generationConfig"], "generationConfig", GENERATION_FIELDS) ?? unknownField(generation?.["thinkingConfig"], "generationConfig.thinkingConfig", GEMINI_THINKING_FIELDS);
  if (field !== undefined) return refused(`field ${shown(field)} is not relayed`);
  if (model !== rules.name && !rules.annex.includes(model)) return refused(`model ${shown(model)} is neither ${rules.name} nor a declared annex model`);
  if (model === rules.name && rules.effort !== "default") {
    if (effort !== undefined && effort !== rules.effort) return refused(`effort ${shown(effort)} is not the declared ${rules.effort}`);
    if (thinking?.["thinkingBudget"] !== undefined) return refused(`a thinking budget would replace the declared effort ${rules.effort}`);
  }
  const tool = googleTool(request["tools"]);
  if (tool !== undefined) return refused(tool);
  return { ...found, forwarded: Buffer.from(JSON.stringify(request)) };
}

// API Responses d'OpenAI, pour Codex en mode clé d'API (#256, B7). Champs :
// ceux d'Ollama ci-dessus ; types d'outils et en-têtes : sonde hors réseau du
// 04/12 (0.174.0). La websocket que Codex essaie d'abord n'est pas relayée.
const OPENAI_SENT_HEADERS = /^(content-type|accept|user-agent|version|originator|openai-beta|session[-_]id|thread-id|x-client-request-id|x-codex-[a-z-]+)$/;
const OPENAI_RETURNED_HEADERS = /^(content-type|retry-after|x-request-id|x-ratelimit-[a-z-]+|x-codex-[a-z-]+)$/;

// A4 : les fonctions et les outils libres sont exécutés par le client, la
// recherche d'outils quand elle le dit.
function openAiTool(tools: unknown): string | undefined {
  if (tools === undefined) return undefined;
  if (!Array.isArray(tools)) return "tools are not a list";
  for (const tool of tools) {
    const type = record(tool)?.["type"];
    const client = type === "function" || type === "custom" || (type === "tool_search" && record(tool)?.["execution"] === "client");
    if (!client) return `tool ${named(type)} is run by OpenAI`;
  }
  return undefined;
}

const remote = (value: unknown) => value !== undefined && value !== null && !(typeof value === "string" && value.startsWith("data:"));

function fetchedInput(items: unknown): boolean {
  return list(items).some((item) => {
    const object = record(item);
    if (object === undefined) return false;
    if (object["type"] === "input_image" && remote(object["image_url"])) return true;
    if (object["type"] === "input_file" && object["file_url"] !== undefined) return true;
    return fetchedInput(object["content"]) || fetchedInput(object["output"]);
  });
}

function askedOfOpenAi(rules: RelayRules, content: Buffer | undefined): Asked {
  const request = content === undefined ? undefined : parsed(content.toString("utf8"));
  if (request === undefined) return { refusal: "the body is not a JSON object of a readable size" };
  const model = typeof request["model"] === "string" ? request["model"] : undefined;
  const effort = record(request["reasoning"])?.["effort"];
  const found: Asked = { ...(model === undefined ? {} : { model: shown(model) }), ...(typeof effort === "string" ? { effort: shown(effort) } : {}) };
  const refused = (refusal: string): Asked => ({ ...found, refusal });
  const field = Object.keys(request).find((key) => !FIELDS.has(key)) ?? unknownField(request["reasoning"], "reasoning", REASONING_FIELDS);
  if (field !== undefined) return refused(`field ${shown(field)} is not relayed`);
  if (model !== rules.name && !rules.annex.includes(model ?? "")) return refused(`model ${named(model)} is neither ${rules.name} nor a declared annex model`);
  if (model === rules.name && rules.effort !== "default" && effort !== undefined && effort !== rules.effort) return refused(`effort ${named(effort)} is not the declared ${rules.effort}`);
  const tool = openAiTool(request["tools"]);
  if (tool !== undefined) return refused(tool);
  if (fetchedInput(request["input"])) return refused("an input names a URL OpenAI would fetch");
  return { ...found, forwarded: Buffer.from(JSON.stringify(request)) };
}

interface Read {
  completed: boolean;
  usage?: unknown;
  served?: string;
}

// Une réponse des messages : un flux (`message_start`, `message_delta`,
// `message_stop`) ou un objet `message`.
function messageOf(text: string): Read {
  const events = text.split("\n").flatMap((line) => (line.startsWith("data:") ? [parsed(line.slice(5).trim())] : []));
  const message = events.length === 0 ? parsed(text) : record(events.find((event) => event?.["type"] === "message_start")?.["message"]);
  if (message === undefined || message["type"] !== "message") return { completed: false };
  const usage = events.filter((event) => event?.["type"] === "message_delta").reduce((sum, event) => ({ ...sum, ...record(event?.["usage"]) }), { ...record(message["usage"]) });
  const served = message["model"];
  return { completed: events.length === 0 || events.some((event) => event?.["type"] === "message_stop"), usage, ...(typeof served === "string" ? { served: shown(served) } : {}) };
}

// Sur un secret refusé (401), le message n'est pas relevé : le fournisseur y
// cite la clé, qu'il masque à sa façon et que l'expurgation ne reconnaît pas
// (sonde de Codex du 04/12).
function errorOf(text: string, status: number): string | undefined {
  const error = record(parsed(text)?.["error"]);
  if (error === undefined) return undefined;
  const kind = String(error["type"] ?? error["status"]);
  return shown(status === 401 ? kind : `${kind}: ${String(error["message"])}`);
}

// Une réponse de Gemini : un flux de morceaux, ou un objet ; entière quand un
// candidat dit pourquoi il s'est arrêté.
function candidatesOf(text: string): Read {
  const events = text.split("\n").flatMap((line) => (line.startsWith("data:") ? [parsed(line.slice(5).trim())] : []));
  const chunks = (events.length === 0 ? [parsed(text)] : events).flatMap((chunk) => (chunk === undefined ? [] : [chunk]));
  const served = chunks.map((chunk) => chunk["modelVersion"]).find((version) => typeof version === "string");
  const usage = chunks.map((chunk) => chunk["usageMetadata"]).filter((found) => found !== undefined).at(-1);
  const completed = chunks.some((chunk) => list(chunk["candidates"]).some((candidate) => typeof record(candidate)?.["finishReason"] === "string"));
  return { completed, ...(usage === undefined ? {} : { usage }), ...(typeof served === "string" ? { served: shown(served) } : {}) };
}

// Ce que la passerelle fait d'une requête : la refuser, ou l'envoyer.
interface Plan {
  wanted: Asked;
  upstream?: string;
  headers?: OutgoingHttpHeaders;
  returned?: (headers: IncomingHttpHeaders) => OutgoingHttpHeaders;
  read?: (text: string) => Read;
}

function ofModelServer(model: ModelRules, method: string, path: string, received: Buffer | undefined): Plan {
  if (!model.routes.includes(`${method} ${path}`)) return { wanted: { refusal: `route ${method} ${path} is not allowed` } };
  const generates = path === RESPONSES;
  const wanted: Asked = generates ? asked(model, received) : received === undefined ? {} : { forwarded: received };
  return {
    wanted,
    upstream: model.upstream,
    headers: { "content-type": "application/json" },
    returned: (headers) => ({ "content-type": headers["content-type"] ?? "application/json" }),
    read: generates ? responseOf : () => ({ completed: true }),
  };
}

// Ce qu'un fournisseur relayé a de propre.
interface Dialect {
  // La requête de cette route, ou son absence si la route n'est pas relayée.
  route(method: string, path: string): { asked: (received: Buffer | undefined) => Asked; read: (text: string) => Read } | undefined;
  sent: RegExp;
  returned: RegExp;
}

const counted = (): Read => ({ completed: true });

function dialect(rules: RelayRules): Dialect {
  if (rules.api === "anthropic") {
    return {
      route: (method, path) => (MESSAGE_ROUTES.includes(`${method} ${path}`) ? { asked: (received) => askedOfAnthropic(rules, received), read: path.includes("/count_tokens") ? counted : messageOf } : undefined),
      sent: SENT_HEADERS,
      returned: RETURNED_HEADERS,
    };
  }
  if (rules.api === "openai") {
    return {
      route: (method, path) => (method === "POST" && path === RESPONSES ? { asked: (received) => askedOfOpenAi(rules, received), read: responseOf } : undefined),
      sent: OPENAI_SENT_HEADERS,
      returned: OPENAI_RETURNED_HEADERS,
    };
  }
  return {
    route: (method, path) => {
      const found = method === "POST" ? GEMINI_ROUTE.exec(path) : null;
      if (found === null) return undefined;
      return { asked: (received) => askedOfGemini(rules, found[1] as string, received), read: found[2] === "countTokens" ? counted : candidatesOf };
    },
    sent: GEMINI_SENT_HEADERS,
    returned: GEMINI_RETURNED_HEADERS,
  };
}

const only = (headers: IncomingHttpHeaders, names: RegExp): OutgoingHttpHeaders => Object.fromEntries(Object.entries(headers).filter(([name]) => names.test(name)));

function ofRelay(rules: RelayRules, secret: string, method: string, path: string, incoming: IncomingHttpHeaders, received: Buffer | undefined): Plan {
  const spoken = dialect(rules);
  const route = spoken.route(method, path);
  if (route === undefined) return { wanted: { refusal: `route ${method} ${path} is not allowed` } };
  if (incoming["content-encoding"] !== undefined) return { wanted: { refusal: "a compressed body cannot be checked" } };
  const { header } = rules.credential;
  return {
    wanted: route.asked(received),
    upstream: rules.upstream,
    // Réponse non compressée : la passerelle y lit le modèle et l'usage.
    headers: { ...only(incoming, spoken.sent), "accept-encoding": "identity", [header]: header === "authorization" ? `Bearer ${secret}` : secret },
    returned: (found) => only(found, spoken.returned),
    read: route.read,
  };
}

type Planner = (method: string, path: string, headers: IncomingHttpHeaders, received: Buffer | undefined) => Plan;

function planner(rules: GatewayRules, env: Readonly<Record<string, string | undefined>>): Planner {
  const { model, relay } = rules;
  if (relay !== undefined) {
    const secret = env[relay.credential.variable] ?? "";
    if (secret === "") throw new Error(`${relay.credential.variable} is not set in the environment of the gateway: no secret for the declared access`);
    return (method, path, headers, received) => ofRelay(relay, secret, method, path, headers, received);
  }
  if (model !== undefined) return (method, path, _, received) => ofModelServer(model, method, path, received);
  return (method, path) => ({ wanted: { refusal: `route ${method} ${path} is not allowed` } });
}

async function forward(planned: Planner, log: Log, incoming: IncomingMessage, answer: ServerResponse): Promise<void> {
  const startedAt = Date.now();
  const at = now();
  const method = incoming.method ?? "";
  const path = incoming.url ?? "";
  const received = await body(incoming);
  // Rien de ce que l'agent envoie ne doit faire tomber la passerelle : une
  // passerelle perdue vaudrait une relance (revue de spec de #256). Une
  // requête que le contrôle ne sait pas lire est refusée.
  let plan: Plan;
  try {
    plan = planned(method, path, incoming.headers, received);
  } catch (error) {
    plan = { wanted: { refusal: `the request cannot be checked: ${shown((error as Error).message)}` } };
  }
  const { wanted, upstream, headers, returned, read } = plan;
  const content = wanted.forwarded;
  const done = (rest: { status: number; completed: boolean; usage?: unknown; served?: string; upstreamError?: string }) =>
    log({ kind: "request", at, method: shown(method), path: shown(path), ...(wanted.model === undefined ? {} : { model: wanted.model }), ...(wanted.effort === undefined ? {} : { effort: wanted.effort }), allowed: wanted.refusal === undefined, ...(wanted.refusal === undefined ? {} : { refusal: wanted.refusal }), ...rest, durationMs: Date.now() - startedAt });
  if (wanted.refusal !== undefined || upstream === undefined) {
    // Une forme d'erreur que lisent les trois API : `error.type` (Anthropic,
    // OpenAI), `error.code` et `error.status` (Google).
    answer.writeHead(403, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "permission_error", code: 403, status: "PERMISSION_DENIED", message: `refused by the bench gateway: ${wanted.refusal}` } }));
    done({ status: 403, completed: false });
    return;
  }
  const target = new URL(path, upstream);
  let logged = false;
  const once = (rest: Parameters<typeof done>[0]) => {
    if (!logged) done(rest);
    logged = true;
  };
  const send = target.protocol === "https:" ? httpsRequest : httpRequest;
  const sent = send(target, { method, headers: { ...headers, ...(content === undefined ? {} : { "content-length": String(content.length) }) } }, (response) => {
    const status = response.statusCode ?? 502;
    // Sur un secret refusé, le corps du fournisseur cite la clé : l'agent n'en
    // reçoit qu'un de la passerelle (revue de spec de #256).
    const hidden = status === 401;
    answer.writeHead(status, hidden ? { "content-type": "application/json" } : returned?.(response.headers));
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      if (!hidden) answer.write(chunk);
    });
    response.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const found = read?.(text) ?? { completed: false };
      const error = status === 200 ? undefined : errorOf(text, status);
      once({ status, ...found, completed: status === 200 && found.completed, ...(error === undefined ? {} : { upstreamError: error }) });
      answer.end(hidden ? JSON.stringify({ type: "error", error: { type: "authentication_error", code: 401, status: "UNAUTHENTICATED", message: "the provider refuses the access of the bench gateway" } }) : undefined);
    });
    response.on("error", (error) => {
      once({ status, completed: false, upstreamError: error.message });
      answer.destroy();
    });
  });
  sent.on("error", (error) => {
    once({ status: 502, completed: false, upstreamError: error.message });
    if (!answer.headersSent) answer.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "api_error", message: "the model server does not answer the bench gateway" } }));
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

export function startGateway(rules: GatewayRules, write: Log, port: number, host: string, env: Readonly<Record<string, string | undefined>> = process.env): Server {
  const planned = planner(rules, env);
  const refusals = { request: 0, connect: 0 };
  const log: Log = (entry) => {
    if ((entry.kind === "request" || entry.kind === "connect") && !entry.allowed) {
      const count = ++refusals[entry.kind];
      if (count === MAX_REFUSALS + 1) write({ kind: "truncated", at: entry.at, of: entry.kind });
      if (count > MAX_REFUSALS) return;
    }
    write(entry);
  };
  const server = createServer((incoming, answer) => void forward(planned, log, incoming, answer));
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
