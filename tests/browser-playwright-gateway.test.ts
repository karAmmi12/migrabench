// Relais à jeton du serveur de Playwright du navigateur du banc (#160) : seul
// le porteur du jeton de la pile joint `run-server`, qui n'écoute que sur la
// boucle locale du conteneur. Le candidat, sur le même réseau `default`, ne
// doit ni piloter ce serveur ni lire son chemin par `GET /json`.
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { routePlaywrightRequest, startPlaywrightGateway, startPlaywrightServer } from "../fixtures/browser/playwright-gateway.mjs";

const TOKEN = "a".repeat(64);
const head = (requestLine: string) => `${requestLine}\r\nHost: 127.0.0.1:8095\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`;

describe("routePlaywrightRequest", () => {
  it("relays the connection of the holder of the token, without the token in the forwarded path", () => {
    expect(routePlaywrightRequest(head(`GET /${TOKEN}/ HTTP/1.1`), TOKEN)).toEqual({ kind: "playwright", head: head("GET / HTTP/1.1") });
  });

  it("keeps the query of the forwarded path", () => {
    expect(routePlaywrightRequest(head(`GET /${TOKEN}/?browser=chromium HTTP/1.1`), TOKEN)).toEqual({ kind: "playwright", head: head("GET /?browser=chromium HTTP/1.1") });
  });

  // Le healthcheck du service lit `GET /json` avec le jeton.
  it("relays the discovery of the holder of the token", () => {
    expect(routePlaywrightRequest(head(`GET /${TOKEN}/json HTTP/1.1`), TOKEN)).toEqual({ kind: "playwright", head: head("GET /json HTTP/1.1") });
  });

  // Témoins : tout ce qui ne porte pas le jeton est refusé.
  it.each([
    ["the discovery without the token", "GET /json HTTP/1.1"],
    ["a connection without the token", "GET / HTTP/1.1"],
    ["a wrong token", `GET /${"b".repeat(64)}/ HTTP/1.1`],
    ["a token prefix", `GET /${TOKEN.slice(0, 63)}/ HTTP/1.1`],
    ["a longer token", `GET /${TOKEN}a/ HTTP/1.1`],
    ["the token without a path after it", `GET /${TOKEN} HTTP/1.1`],
    ["another method", `POST /${TOKEN}/ HTTP/1.1`],
    ["a malformed request line", `GET /${TOKEN}/`],
  ])("refuses %s", (_, requestLine) => {
    expect(routePlaywrightRequest(head(requestLine), TOKEN)).toEqual({ kind: "refused" });
  });

  it("refuses a head without the end of its request line", () => {
    expect(routePlaywrightRequest(`GET /${TOKEN}/ HTTP/1.1`, TOKEN)).toEqual({ kind: "refused" });
  });

  it.each([
    ["no token in the service", undefined],
    ["an empty token", ""],
    ["a short token", "a".repeat(31)],
  ])("refuses everything with %s", (_, token) => {
    expect(routePlaywrightRequest(head(`GET /${token ?? ""}/ HTTP/1.1`), token)).toEqual({ kind: "refused" });
  });
});

// #169 : `run-server` n'écoute plus sur un port de la boucle locale, que le
// JavaScript d'une page du navigateur du banc joindrait, mais sur une socket
// Unix, qu'une page ne peut pas ouvrir. La passerelle y relaie le porteur du
// jeton.
describe("startPlaywrightGateway", () => {
  const closing: (() => void)[] = [];
  afterEach(() => {
    for (const close of closing.splice(0)) close();
  });

  const listening = (server: Server | import("node:net").Server, ...args: unknown[]) =>
    new Promise<void>((resolve) => (server.listen as (...a: unknown[]) => void)(...args, () => resolve()));

  it("relays the holder of the token to the Playwright server on its Unix socket", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mb-pw-gateway-"));
    const serverSocket = join(dir, "server.sock");
    const upstream = createServer((request, response) => response.end(`${request.method} ${request.url}`));
    await listening(upstream, serverSocket);
    const gateway = startPlaywrightGateway({ port: 0, token: TOKEN, serverSocket });
    await new Promise((resolve) => gateway.once("listening", resolve));
    closing.push(() => {
      gateway.close();
      upstream.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const { port } = gateway.address() as AddressInfo;
    const relayed = await fetch(`http://127.0.0.1:${port}/${TOKEN}/json`);
    expect(await relayed.text()).toBe("GET /json");
    expect((await fetch(`http://127.0.0.1:${port}/json`)).status).toBe(403);
  });
});

// #169 : la CLI ne lance pas `run-server` sur une socket Unix (`--port` est
// converti en nombre). Le serveur est lancé par `remote.PlaywrightServer`, API
// interne de playwright-core : ce test échoue à la montée de version qui la
// retire, avec ce qu'il faut faire.
describe("startPlaywrightServer", () => {
  it("starts the Playwright server of playwright-core on a Unix socket", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mb-pw-server-"));
    const socketPath = join(dir, "server.sock");
    const server = await startPlaywrightServer(createRequire(import.meta.url)("playwright-core/lib/coreBundle"), socketPath);
    try {
      const body = await new Promise<string>((resolve, reject) => {
        request({ socketPath, path: "/json" }, (response) => {
          let text = "";
          response.on("data", (chunk) => (text += chunk));
          response.on("end", () => resolve(text));
        })
          .on("error", reject)
          .end();
      });
      expect(JSON.parse(body)).toEqual({ wsEndpointPath: "/" });
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says what to do when playwright-core no longer exports its server", async () => {
    await expect(startPlaywrightServer({ remote: {} }, "/tmp/never.sock")).rejects.toThrow(
      "playwright-core no longer exports remote.PlaywrightServer from lib/coreBundle: after a version bump, find how its run-server builds its server",
    );
  });
});
