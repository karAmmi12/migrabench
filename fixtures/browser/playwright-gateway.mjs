// Passerelle du serveur de Playwright du navigateur du banc (#160, décision de
// Karim du 27/11) : seule cette passerelle est publiée. Un chemin secret de
// `run-server` (`--path`) ne suffirait pas : il répond à `GET /json` par
// `{"wsEndpointPath": "<chemin>"}`, sans contrôle.
//
// Le serveur de Playwright écoute sur une socket Unix, jamais sur un port
// (#169) : les pages du candidat s'affichent dans ce conteneur, et leur
// JavaScript joint tout port de sa boucle locale, alors qu'une page ne peut
// pas ouvrir de socket Unix. Le contrôle d'`Origin` de `run-server` ne
// suffirait pas : il accepte toute origine sur `127.0.0.1` ou `localhost`
// (`WSServer._isAllowedOrigin` de playwright-core 1.65.1), où sont justement
// servies les pages du candidat.
//
// Toute requête porte le jeton de la pile en tête de son chemin
// (token-gateway.mjs) : `GET /<jeton>/…` est relayé au serveur de Playwright,
// chemin réécrit sans `/<jeton>`. Le jeton n'est jamais relayé. Le reste est
// refusé, `GET /json` compris.
//
// Sans dépendance hors de Node : le fichier est monté tel quel dans le
// conteneur, et importé par les tests du banc.
import { headServer, relayTo, respond, tokenRequest } from "./token-gateway.mjs";

/**
 * Route d'une requête, d'après son en-tête complet (jusqu'à la ligne vide).
 * @param {string} head
 * @param {string | undefined} token
 * @returns {{ kind: "refused" } | { kind: "playwright", head: string }}
 */
export function routePlaywrightRequest(head, token) {
  const request = tokenRequest(head, token);
  if (request === undefined || request.method !== "GET") return { kind: "refused" };
  return { kind: "playwright", head: `GET ${request.path} HTTP/1.1${request.headerTail}` };
}

/**
 * Démarre le serveur de Playwright du banc sur la socket Unix `socketPath`.
 * La CLI ne le permet pas : `run-server` convertit `--port` en nombre. Il est
 * donc lancé par `remote.PlaywrightServer` de `lib/coreBundle`, une API
 * interne de playwright-core, celle qu'appelle `run-server` avec les mêmes
 * options (`mode: "default"`, `path: "/"`, sans limite de clients).
 * `coreBundle` : le module `playwright-core/lib/coreBundle` chargé par
 * l'appelant.
 * @param {any} coreBundle
 * @param {string} socketPath
 * @returns {Promise<{ close(): Promise<void> }>}
 */
export async function startPlaywrightServer(coreBundle, socketPath) {
  const PlaywrightServer = coreBundle?.remote?.PlaywrightServer;
  if (typeof PlaywrightServer !== "function") {
    throw new Error(
      "playwright-core no longer exports remote.PlaywrightServer from lib/coreBundle: after a version bump, find how its run-server builds its server, " +
        "and start it on a Unix socket again (fixtures/browser/playwright-gateway.mjs, #169). Never fall back to a TCP port: a page of the candidate would reach it.",
    );
  }
  const server = new PlaywrightServer({ mode: "default", path: "/", maxConnections: Infinity });
  await server.listen(socketPath);
  return server;
}

/**
 * Démarre la passerelle : `port` publié, `serverSocket` la socket Unix du
 * serveur de Playwright.
 * @param {{ port: number, token: string | undefined, serverSocket: string }} options
 */
export function startPlaywrightGateway({ port, token, serverSocket }) {
  const server = headServer((socket, head, body) => {
    const route = routePlaywrightRequest(head, token);
    if (route.kind === "refused") return respond(socket, "403 Forbidden");
    relayTo(socket, serverSocket, route.head, body);
  });
  server.listen(port, "0.0.0.0");
  return server;
}
