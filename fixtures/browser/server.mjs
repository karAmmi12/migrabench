// Navigateur du banc (#78) : service `browser` de docker-compose.yml, dans
// l'image officielle de Playwright épinglée par empreinte. Chromium et ses
// dépendances système sont ceux de l'image ; le serveur de Playwright est le
// playwright-core du dépôt, monté en lecture seule, à la version de
// @playwright/test (tests/browser-image-sync.test.ts).
//
// Relais local : le navigateur voit le legacy, le service d'archivage et le
// candidat aux mêmes adresses que depuis l'hôte (`127.0.0.1` et `localhost`),
// ce qui garde `BASE_URL`, les URL des HAR, le contexte sûr et le lien
// « Accusé de remise » du legacy, écrit en dur sur `localhost:8090`. Seuls ces
// trois ports sont relayés. Le service est sur le réseau `default` seul : il
// ne joint pas l'API interne (ADR 0004).
//
// Passerelle CDP (#134, cdp-gateway.mjs) : un Chromium de l'image, lancé à la
// demande du porteur du jeton de la pile, pour Lighthouse. Il parle CDP par un
// pipe, sans port (#169).
//
// Passerelle du serveur de Playwright (#160, playwright-gateway.mjs) : le
// serveur écoute sur une socket Unix, qu'une page du candidat ne peut pas
// ouvrir (#169), et seul le porteur du jeton de la pile le joint par le port
// 3000.
//
// Aucune autre écoute TCP : toute écoute sur la boucle locale du conteneur est
// joignable par le JavaScript des pages du candidat
// (tests/browser-listening-ports-stack.test.ts).
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCdpGateway, webSocketServerClass } from "./cdp-gateway.mjs";
import { startPlaywrightGateway, startPlaywrightServer } from "./playwright-gateway.mjs";

const ROUTES = [
  [8080, "legacy", 8080],
  [8090, "archive", 8090],
  [8100, "candidate", 8100],
];
for (const [local, host, port] of ROUTES) {
  for (const address of ["127.0.0.1", "::1"]) {
    createServer((socket) => {
      const upstream = createConnection({ host, port });
      const close = () => {
        socket.destroy();
        upstream.destroy();
      };
      socket.on("error", close);
      upstream.on("error", close);
      socket.pipe(upstream).pipe(socket);
    }).listen(local, address);
  }
}

const require = createRequire(import.meta.url);
// Chromium complet de l'image (pas le headless shell de Playwright), celui
// que Playwright lancerait avec le canal `chromium`.
const { chromium } = require("/opt/playwright-core");
const WebSocketServer = webSocketServerClass(require("/opt/playwright-core/lib/utilsBundle"));
const gateway = startCdpGateway({ port: 9222, token: process.env.MB_BROWSER_TOKEN, executablePath: chromium.executablePath(), WebSocketServer });

// Socket du serveur de Playwright, dans un dossier tiré au démarrage.
const serverSocket = join(mkdtempSync(join(tmpdir(), "mb-playwright-")), "server.sock");
const server = await startPlaywrightServer(require("/opt/playwright-core/lib/coreBundle"), serverSocket);
startPlaywrightGateway({ port: 3000, token: process.env.MB_BROWSER_TOKEN, serverSocket });
console.log(`Playwright server listening on ${serverSocket}`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    gateway.closeAll();
    void server.close().finally(() => process.exit(0));
  });
}
