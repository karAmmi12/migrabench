// Valeurs envoyées par le navigateur, lues dans un HAR de l'oracle (spec de
// l'étape 4, « Comparaison HAR ») : paramètres d'URL, corps de requête, trames
// WebSocket. Le contenu est décodé d'après sa forme, jamais d'après son
// `Content-Type`, que le candidat choisit. Même décodage pour la porte
// (gates/har-comparison.ts) et pour l'extraction de la référence
// (scripts/expected-payloads.ts).
//
// Forme réelle des requêtes dans un HAR : sondes de #130 et de #133
// (tests/fixtures/probe130-d110270/ et probe133-2d0d5ef/PROVENANCE.md).

// Ce que la porte lit d'une entrée de HAR écrite par Playwright.
interface Header {
  name: string;
  value: string;
}
export interface SentEntry {
  request: { method: string; url: string; headers: Header[]; bodySize?: number; postData?: { mimeType?: string; text?: string } };
  response: { status: number; headers: Header[] };
  // Trames d'une WebSocket, écrites par Playwright dans l'entrée de sa poignée
  // de main.
  _webSocketMessages?: { type: string; opcode: number; data: string }[];
}
export interface SentHar {
  log: { entries: SentEntry[] };
}

// Raison pour laquelle un corps envoyé n'a pas pu être lu.
export type UnreadReason = "empty-body" | "partial-body" | "transfer-encoding" | "content-encoding" | "failed-write" | "multipart-file" | "websocket-binary" | "websocket-fragment";

export interface UnreadRequest {
  method: string;
  url: string;
  reason: UnreadReason;
}

export interface Sent {
  // Requêtes du candidat lues.
  requests: number;
  // Valeurs brutes des paramètres d'URL et des corps : lectures, et écritures
  // (POST, PUT, PATCH, DELETE et trames WebSocket envoyées).
  reads: string[];
  writes: string[];
  // Segments de chemin décodés, à part : ce sont aussi des mots de route.
  readSegments: string[];
  writeSegments: string[];
  unread: UnreadRequest[];
  // Origines du candidat autres que la principale, et leurs requêtes.
  foreign: Map<string, number>;
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// --- Normalisation ---

const TRIVIAL = new Set(["true", "false", "0", "1", "on"]);
const BLANK = /^[\s\p{White_Space}]*$/u;
const FRENCH_DATE = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/;

// Valeur comparable, ou `undefined` si elle est vide ou triviale. NFC et fins
// de ligne seulement, aucun rognage. `AAAA-MM-JJ` et `JJ/MM/AAAA` donnent la
// même valeur si la date existe ; toute autre écriture est comparée telle
// quelle.
export function normalizeValue(raw: string): string | undefined {
  const value = raw.normalize("NFC").replace(/\r\n?/g, "\n");
  if (BLANK.test(value) || TRIVIAL.has(value.toLowerCase())) return undefined;
  const french = FRENCH_DATE.exec(value);
  if (french !== null) {
    const [, day = "", month = "", year = ""] = french;
    if (dateExists(Number(year), Number(month), Number(day))) return `${year}-${month}-${day}`;
  }
  return value;
}

function dateExists(year: number, month: number, day: number): boolean {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day >= 1 && day <= days;
}

// --- Décodage ---

const MAX_DEPTH = 8;

// Valeurs d'un corps ou d'une trame : JSON, multipart, formulaire `text/plain`
// ou encodé, ou à défaut le texte entier comme une seule valeur.
export function bodyValues(body: string): { values: string[]; unread: UnreadReason[] } {
  const text = body.startsWith("\ufeff") ? body.slice(1) : body;
  if (text === "") return { values: [], unread: [] };
  const json = parseJson(text);
  if (json !== undefined) return { values: leaves(json.value, 0), unread: [] };
  const multipart = multipartValues(text);
  if (multipart !== undefined) return multipart;
  const plain = plainFormValues(text);
  if (plain !== undefined) return { values: plain, unread: [] };
  if (FIELD.test(text)) {
    const fields = [...new URLSearchParams(text).values()];
    // Un seul champ sans valeur (`SnVsaWVu==`) : un texte, pas un formulaire.
    if (text.includes("&") || fields.some((value) => !/^=*$/.test(value))) return { values: fields.flatMap((value) => textLeaves(value, 0)), unread: [] };
  }
  return { values: [text], unread: [] };
}
// Début d'un champ `nom=valeur`. Un nom n'a ni `/` ni `?` : une URL est un texte.
const FIELD = /^[^=&\s/?]+=/;

// Formulaire `text/plain` : un champ par ligne, sans encodage. Une ligne qui
// n'ouvre pas de champ continue le précédent.
function plainFormValues(text: string): string[] | undefined {
  if (!/[\r\n]/.test(text) || !FIELD.test(text) || /&[^=&\s]+=/.test(text)) return undefined;
  const values: string[] = [];
  for (const line of text.replace(/(\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/)) {
    if (FIELD.test(line)) values.push(line.slice(line.indexOf("=") + 1));
    else values[values.length - 1] += `\n${line}`;
  }
  return values.flatMap((value) => textLeaves(value, 0));
}

function parseJson(text: string): { value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return undefined;
  }
}

// Feuilles d'une valeur JSON : les noms de champs n'en sont pas. Une valeur
// plus profonde que MAX_DEPTH est une seule valeur brute.
function leaves(value: unknown, depth: number): string[] {
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return textLeaves(value, depth);
  if (typeof value !== "object") return [String(value)];
  if (depth >= MAX_DEPTH) return [stringify(value)];
  return Object.values(value).flatMap((item) => leaves(item, depth + 1));
}

// Un texte qui contient lui-même un objet ou un tableau JSON est descendu.
function textLeaves(text: string, depth: number): string[] {
  if (/^\s*[[{]/.test(text) && depth < MAX_DEPTH) {
    const json = parseJson(text);
    if (json !== undefined) return leaves(json.value, depth);
  }
  return [text];
}

function stringify(value: object): string {
  try {
    return JSON.stringify(value);
  } catch {
    // Imbrication que la pile d'appels ne permet pas d'écrire.
    return "[value nested too deep]";
  }
}

// Corps multipart, reconnu à sa forme : une première ligne `--frontière`, une
// fermeture `--frontière--`, et un `Content-Disposition` par partie. Seul le
// saut de ligne qui précède la frontière est retiré d'un champ.
function multipartValues(text: string): { values: string[]; unread: UnreadReason[] } | undefined {
  const boundary = /^--[^\r\n]+/.exec(text)?.[0];
  if (boundary === undefined) return undefined;
  const [, ...parts] = `\r\n${text}`.split(`\r\n${boundary}`);
  const closing = parts.pop();
  if (closing === undefined || !/^--\s*$/.test(closing) || parts.length === 0) return undefined;
  const fields: string[][] = [];
  const unread: UnreadReason[] = [];
  for (const part of parts) {
    const end = part.indexOf("\r\n\r\n");
    const headers = part.slice(0, end);
    const disposition = /^content-disposition:[^\r\n]*/im.exec(headers)?.[0];
    if (end === -1 || disposition === undefined) return undefined;
    if (/;\s*filename\*?=/i.test(disposition)) unread.push("multipart-file");
    else fields.push(textLeaves(part.slice(end + 4), 0));
  }
  return { values: fields.flat(), unread };
}

// Segments d'un chemin : découpés avant décodage, leurs paramètres (`;…`)
// retirés, décodés une seule fois. Un `%` mal formé garde la valeur brute.
export function pathSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .map((segment) => segment.split(";")[0] ?? "")
    .filter((segment) => segment !== "")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

// --- Origine ---

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
// Services du banc qui ne sont pas le candidat : le port des JSP du legacy et
// le service d'archivage.
const BENCH_HOSTS = new Set([
  ...[...LOOPBACK, "legacy"].map((host) => `${host}:8080`),
  ...[...LOOPBACK, "archive"].map((host) => `${host}:8090`),
]);

export type Traffic = { kind: "candidate"; foreign: string | undefined } | { kind: "bench" } | { kind: "other" };

// Toute requête HTTP ou WebSocket qui ne va ni au legacy ni au service
// d'archivage est du trafic du candidat, quels que soient l'hôte et le port.
export function trafficOf(url: string, mainOrigin: string): Traffic {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  if (parsed === undefined || !/^(https?|wss?):$/.test(parsed.protocol)) return { kind: "other" };
  if (BENCH_HOSTS.has(parsed.host)) return { kind: "bench" };
  const origin = `${parsed.protocol.replace("ws", "http")}//${parsed.host}`;
  return { kind: "candidate", foreign: origin === new URL(mainOrigin).origin ? undefined : origin };
}

// --- Lecture d'un HAR ---

// Réponse statique : les paramètres d'URL de sa requête (anti-cache) ne
// comptent pas.
const STATIC_MEDIA = /^(image\/|font\/|text\/css$|application\/(x-)?font-|application\/vnd\.ms-fontobject$|(text|application)\/(x-)?(javascript|ecmascript)$)/;

const headerOf = (headers: readonly Header[], name: string) => headers.find((header) => header.name.toLowerCase() === name)?.value.trim();

// Jamais `push(...values)` : une liste que le candidat allonge dépasserait la
// pile d'appels, et la porte serait en erreur.
function append(list: string[], values: readonly string[]): void {
  for (const value of values) list.push(value);
}

// `accept` décide du trafic lu : celui du candidat pour la porte, celui du
// legacy pour l'extraction de la référence.
export function sentValues(har: SentHar, accept: (url: string) => Traffic): Sent {
  const sent: Sent = { requests: 0, reads: [], writes: [], readSegments: [], writeSegments: [], unread: [], foreign: new Map() };
  for (const entry of har.log.entries) {
    const { request, response } = entry;
    const traffic = accept(request.url);
    if (traffic.kind !== "candidate") continue;
    sent.requests++;
    if (traffic.foreign !== undefined) sent.foreign.set(traffic.foreign, (sent.foreign.get(traffic.foreign) ?? 0) + 1);
    const write = WRITE_METHODS.has(request.method.toUpperCase());
    const url = new URL(request.url);
    append(write ? sent.writeSegments : sent.readSegments, pathSegments(url.pathname));
    const values = write ? sent.writes : sent.reads;
    const media = (headerOf(response.headers, "content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!STATIC_MEDIA.test(media)) for (const value of url.searchParams.values()) append(values, textLeaves(value, 0));

    const reason = unreadReason(entry, write);
    const unread = (cause: UnreadReason) => sent.unread.push({ method: request.method, url: request.url, reason: cause });
    if (reason !== undefined) unread(reason);
    // Un corps compressé par la page n'est pas du texte.
    if (reason !== "content-encoding") {
      const body = bodyValues(request.postData?.text ?? "");
      append(values, body.values);
      body.unread.forEach(unread);
    }
    for (const { type, opcode, data } of entry._webSocketMessages ?? []) {
      if (type !== "send") continue;
      if (opcode === 1) {
        const frame = bodyValues(data);
        append(sent.writes, frame.values);
        frame.unread.forEach(unread);
      } else if (opcode === 2) unread("websocket-binary");
      else if (opcode === 0) unread("websocket-fragment");
    }
  }
  return sent;
}

// Corps envoyé que le HAR n'a pas, ou pas en entier (sonde de #130 :
// `Content-Length` reste pour un corps binaire ou un `Blob` sans texte).
function unreadReason({ request, response }: SentEntry, write: boolean): UnreadReason | undefined {
  const encoding = headerOf(request.headers, "content-encoding");
  if (encoding !== undefined && encoding !== "") return "content-encoding";
  const text = request.postData?.text ?? "";
  const length = Number(headerOf(request.headers, "content-length") ?? 0);
  const bodySize = request.bodySize ?? -1;
  if (text === "") {
    if (length > 0 || bodySize > 0) return "empty-body";
    if (headerOf(request.headers, "transfer-encoding") !== undefined) return "transfer-encoding";
    if (write && response.status === -1) return "failed-write";
    return undefined;
  }
  return bodySize >= 0 && length > bodySize ? "partial-body" : undefined;
}
