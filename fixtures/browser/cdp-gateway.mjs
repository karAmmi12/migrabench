// Passerelle CDP du navigateur du banc (#134, décision de Karim du 27/11) :
// Lighthouse parle au Chromium par le protocole DevTools (CDP), que le
// serveur de Playwright ne donne pas. La passerelle lance, à la demande du
// banc, un Chromium de l'image figée, et relaie son CDP vers le port publié.
//
// Le Chromium parle CDP par un pipe (`--remote-debugging-pipe`), jamais par un
// port (#169) : les pages du candidat s'affichent dans ce conteneur, et leur
// JavaScript joindrait un port DevTools ouvert sur sa boucle locale. La
// passerelle fait le pont entre la connexion WebSocket du banc et ce pipe
// (messages JSON terminés par un octet nul, comme Playwright les lit).
//
// Le candidat est sur le réseau `default`, comme ce service : il joint ce
// port. Toute requête doit donc porter le jeton de la pile en tête de son
// chemin (token-gateway.mjs). Le jeton n'est jamais relayé au Chromium.
//
// Routes, toutes sous `/<jeton>/` :
// - `POST launch` : lance un Chromium, rend `{ id, path }`, où `path` est le
//   chemin DevTools du navigateur, `/devtools/browser` ;
// - `POST close/<id>` : arrête ce Chromium ;
// - `GET cdp/<id>/devtools/browser` : ouvre la connexion WebSocket au CDP de
//   ce Chromium, une seule par Chromium : le pipe est un seul canal, et une
//   deuxième connexion mêlerait ses réponses à celles de la première. Sa
//   fermeture arrête le Chromium.
//
// Sans dépendance hors de Node : le fichier est monté tel quel dans le
// conteneur, et importé par les tests du banc. Le serveur WebSocket est celui
// de playwright-core (`wsServer` de lib/utilsBundle, webSocketServerClass),
// passé par l'appelant.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { headServer, respond, tokenRequest } from "./token-gateway.mjs";

// Attente de la première réponse d'un Chromium lancé, sur son pipe.
const LAUNCH_TIMEOUT_MS = 30_000;
// Chemin DevTools du navigateur, le seul servi.
const BROWSER_PATH = "/devtools/browser";
// Identifiant de la commande qui attend que le Chromium réponde, avant toute
// connexion du banc : hors de ceux que tirent ses clients, qui partent de 1.
const READY_ID = 2_147_483_647;

// Options du Chromium lancé : celles de chrome-launcher, avec lequel
// Lighthouse lance Chrome (Launcher.defaultFlags() de chrome-launcher 1.2.3,
// tests/browser-cdp-gateway.test.ts), le nouveau mode headless, et
// `--no-sandbox` : le conteneur tourne en root, comme le lance Playwright.
export const CHROMIUM_FLAGS = [
  "--disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,AutofillServerCommunication,PrivacySandboxSettings4",
  "--disable-extensions",
  "--disable-component-extensions-with-background-pages",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-client-side-phishing-detection",
  "--disable-sync",
  "--metrics-recording-only",
  "--disable-default-apps",
  "--mute-audio",
  "--no-default-browser-check",
  "--no-first-run",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--disable-ipc-flooding-protection",
  "--password-store=basic",
  "--use-mock-keychain",
  "--force-fieldtrials=*BackgroundTracing/default/",
  "--disable-hang-monitor",
  "--disable-prompt-on-repost",
  "--disable-domain-reliability",
  "--propagate-iph-for-testing",
  "--headless=new",
  "--no-sandbox",
];

/**
 * Route d'une requête, d'après son en-tête complet (jusqu'à la ligne vide).
 * @param {string} head
 * @param {string | undefined} token
 * @returns {{ kind: "refused" } | { kind: "launch" } | { kind: "close", id: string } | { kind: "cdp", id: string }}
 */
export function routeRequest(head, token) {
  const refused = { kind: "refused" };
  const request = tokenRequest(head, token);
  if (request === undefined) return refused;
  const { method, path } = request;
  if (method === "POST" && path === "/launch") return { kind: "launch" };
  const close = /^\/close\/(\d+)$/.exec(path);
  if (method === "POST" && close !== null) return { kind: "close", id: close[1] };
  const cdp = /^\/cdp\/(\d+)\/devtools\/browser$/.exec(path);
  if (method === "GET" && cdp !== null) return { kind: "cdp", id: cdp[1] };
  return refused;
}

/**
 * Options d'un Chromium lancé par la passerelle : CDP par un pipe, jamais par
 * un port (#169), et son propre profil.
 * @param {string} userDataDir
 * @returns {string[]}
 */
export function chromiumArgs(userDataDir) {
  return [...CHROMIUM_FLAGS, "--remote-debugging-pipe", `--user-data-dir=${userDataDir}`, "about:blank"];
}

/**
 * Messages du pipe CDP : du JSON terminé par un octet nul, coupé n'importe où
 * par les lectures, caractères compris. Les octets sont gardés jusqu'à l'octet
 * nul, puis décodés en UTF-8.
 */
export class MessageSplitter {
  /** @param {(message: string) => void} onMessage */
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.pending = [];
  }

  /** @param {Buffer} chunk */
  push(chunk) {
    let start = 0;
    let end;
    while ((end = chunk.indexOf(0, start)) !== -1) {
      this.pending.push(chunk.subarray(start, end));
      const message = Buffer.concat(this.pending).toString("utf8");
      this.pending = [];
      start = end + 1;
      this.onMessage(message);
    }
    if (start < chunk.length) this.pending.push(chunk.subarray(start));
  }
}

/**
 * Efface le profil d'un Chromium arrêté. Ses processus fils peuvent y écrire
 * encore (ENOTEMPTY) : l'échec est ignoré, jamais rejeté, car une promesse
 * rejetée sans gestionnaire ferait tomber le service, serveur de Playwright
 * compris (exécution 46006087156 de la CI). Le conteneur est recréé avec la
 * pile, et son /tmp avec lui.
 * @param {string} userDataDir
 * @param {typeof rm} remove
 * @returns {Promise<void>}
 */
export async function removeProfile(userDataDir, remove = rm) {
  await remove(userDataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined);
}

// Identifiant d'un message du pipe, `undefined` s'il n'est pas du JSON : une
// exception dans la lecture du pipe ferait tomber le service.
function messageId(message) {
  try {
    return JSON.parse(message).id;
  } catch {
    return undefined;
  }
}

/**
 * Classe du serveur WebSocket de playwright-core : `wsServer` de
 * `lib/utilsBundle`, une API interne, la même que celle qu'emploie son
 * serveur. `utilsBundle` : le module chargé par l'appelant.
 * @param {any} utilsBundle
 */
export function webSocketServerClass(utilsBundle) {
  const WebSocketServer = utilsBundle?.wsServer;
  if (typeof WebSocketServer !== "function") {
    throw new Error(
      "playwright-core no longer exports wsServer from lib/utilsBundle: after a version bump, find the WebSocket server its own server uses, " +
        "and bridge the CDP pipe with it again (fixtures/browser/cdp-gateway.mjs, #169). Never give the CDP Chromium a port: a page of the candidate would reach it.",
    );
  }
  return WebSocketServer;
}

// Requête minimale pour `handleUpgrade` du serveur WebSocket, d'après
// l'en-tête complet : méthode, chemin et en-têtes en minuscules.
function upgradeRequest(head, socket) {
  const [requestLine, ...lines] = head.split("\r\n");
  const [method, url] = requestLine.split(" ");
  const headers = {};
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { method, url, headers, socket };
}

/**
 * Démarre la passerelle CDP. `WebSocketServer` : la classe du serveur
 * WebSocket de playwright-core (`wsServer` de lib/utilsBundle).
 * @param {{ port: number, token: string | undefined, executablePath: string, WebSocketServer: new (options: { noServer: true }) => any }} options
 */
export function startCdpGateway({ port, token, executablePath, WebSocketServer }) {
  const launched = new Map();
  const webSockets = new WebSocketServer({ noServer: true });
  let nextId = 1;

  async function launch() {
    const id = String(nextId++);
    const userDataDir = await mkdtemp(join(tmpdir(), "mb-cdp-"));
    // Descripteurs 3 et 4 : le pipe CDP, lu et écrit par Chromium.
    const chromium = spawn(executablePath, chromiumArgs(userDataDir), { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
    const [input, output] = [chromium.stdio[3], chromium.stdio[4]];
    const entry = { id, chromium, input, webSocket: undefined, onMessage: () => undefined };
    let exited = false;
    let onExit = () => undefined;
    // Pipe fermé par un Chromium arrêté : l'erreur ne doit pas faire tomber
    // le service, serveur de Playwright compris.
    input.on("error", () => undefined);
    output.on("error", () => undefined);
    const splitter = new MessageSplitter((message) => entry.onMessage(message));
    output.on("data", (chunk) => splitter.push(chunk));
    // Exécutable introuvable ou non lancé : même chose.
    chromium.on("error", () => {
      exited = true;
      onExit();
      void removeProfile(userDataDir);
    });
    chromium.on("exit", () => {
      exited = true;
      onExit();
      launched.delete(id);
      entry.webSocket?.close();
      void removeProfile(userDataDir);
    });
    try {
      await new Promise((resolve, reject) => {
        if (exited) return reject(new Error("Chromium exited before answering on its CDP pipe"));
        const timer = setTimeout(() => reject(new Error(`Chromium did not answer on its CDP pipe within ${LAUNCH_TIMEOUT_MS} ms`)), LAUNCH_TIMEOUT_MS);
        onExit = () => {
          clearTimeout(timer);
          reject(new Error("Chromium exited before answering on its CDP pipe"));
        };
        entry.onMessage = (message) => {
          if (messageId(message) !== READY_ID) return;
          clearTimeout(timer);
          resolve(undefined);
        };
        input.write(`${JSON.stringify({ id: READY_ID, method: "Browser.getVersion" })}\0`);
      });
    } catch (error) {
      chromium.kill("SIGKILL");
      throw error;
    } finally {
      onExit = () => undefined;
      entry.onMessage = () => undefined;
    }
    launched.set(id, entry);
    return { id, path: BROWSER_PATH };
  }

  function close(id) {
    const entry = launched.get(id);
    if (entry === undefined) return false;
    launched.delete(id);
    entry.chromium.kill("SIGKILL");
    entry.webSocket?.close();
    return true;
  }

  // Le Chromium n'est réservé qu'une fois la mise à niveau faite : une
  // mise à niveau ratée le laisse libre. La fermeture du WebSocket du banc
  // arrête le Chromium, sans reconnexion possible : le banc en relance un.
  function bridge(entry, socket, head, body) {
    webSockets.handleUpgrade(upgradeRequest(head, socket), socket, body, (webSocket) => {
      if (entry.webSocket !== undefined || !launched.has(entry.id)) return void webSocket.terminate();
      entry.webSocket = webSocket;
      entry.onMessage = (message) => webSocket.send(message);
      webSocket.on("message", (data, isBinary) => {
        // CDP ne parle qu'en texte, et un octet nul dans une trame binaire
        // décalerait la lecture du pipe : 1003, données non acceptées.
        if (isBinary) return void webSocket.close(1003, "CDP takes text frames only");
        entry.input.write(Buffer.concat([Buffer.from(data), Buffer.from([0])]));
      });
      webSocket.on("close", () => close(entry.id));
      webSocket.on("error", () => webSocket.terminate());
    });
    socket.resume();
  }

  const server = headServer((socket, head, body) => {
    const route = routeRequest(head, token);
    if (route.kind === "refused") return respond(socket, "403 Forbidden");
    if (route.kind === "launch") {
      return void launch().then(
        (result) => respond(socket, "200 OK", result),
        (error) => respond(socket, "500 Internal Server Error", { error: error.message }),
      );
    }
    if (route.kind === "close") return close(route.id) ? respond(socket, "200 OK", {}) : respond(socket, "404 Not Found");
    const entry = launched.get(route.id);
    if (entry === undefined) return respond(socket, "404 Not Found");
    if (entry.webSocket !== undefined) return respond(socket, "409 Conflict");
    bridge(entry, socket, head, body);
  });
  server.listen(port, "0.0.0.0");
  const closeAll = () => {
    for (const id of [...launched.keys()]) close(id);
  };
  return { server, closeAll };
}
