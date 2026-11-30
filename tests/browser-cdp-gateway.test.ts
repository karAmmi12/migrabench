// Passerelle CDP du navigateur du banc (#134) : seul le porteur du jeton de la
// pile lance un Chromium et lui parle. Le candidat, sur le même réseau
// `default`, ne doit jamais joindre le Chromium qui le juge.
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Launcher } from "chrome-launcher";
import { afterEach, describe, expect, it } from "vitest";
import { CHROMIUM_FLAGS, chromiumArgs, MessageSplitter, removeProfile, routeRequest, startCdpGateway, webSocketServerClass } from "../fixtures/browser/cdp-gateway.mjs";

const TOKEN = "a".repeat(64);
const head = (requestLine: string) => `${requestLine}\r\nHost: 127.0.0.1:8096\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`;

describe("routeRequest", () => {
  it("launches a Chromium for the holder of the token", () => {
    expect(routeRequest(head(`POST /${TOKEN}/launch HTTP/1.1`), TOKEN)).toEqual({ kind: "launch" });
  });

  it("closes a launched Chromium by its id", () => {
    expect(routeRequest(head(`POST /${TOKEN}/close/3 HTTP/1.1`), TOKEN)).toEqual({ kind: "close", id: "3" });
  });

  // #169 : le Chromium parle CDP par un pipe, sans port DevTools ; la
  // passerelle sert son seul point d'entrée, celui du navigateur.
  it("relays CDP to a launched Chromium", () => {
    expect(routeRequest(head(`GET /${TOKEN}/cdp/3/devtools/browser HTTP/1.1`), TOKEN)).toEqual({ kind: "cdp", id: "3" });
  });

  // Témoins : tout ce qui ne porte pas le jeton est refusé.
  it.each([
    ["no token", "GET /json/version HTTP/1.1"],
    ["the discovery of the Playwright server", "GET /json HTTP/1.1"],
    ["a wrong token", `POST /${"b".repeat(64)}/launch HTTP/1.1`],
    ["a token prefix", `POST /${TOKEN.slice(0, 63)}/launch HTTP/1.1`],
    ["a longer token", `POST /${TOKEN}a/launch HTTP/1.1`],
    ["an unknown route", `GET /${TOKEN}/json/version HTTP/1.1`],
    ["a launch by GET", `GET /${TOKEN}/launch HTTP/1.1`],
    ["a CDP path outside DevTools", `GET /${TOKEN}/cdp/3/json/new HTTP/1.1`],
    ["the DevTools path of a page", `GET /${TOKEN}/cdp/3/devtools/page/0b1c-42 HTTP/1.1`],
    ["a CDP connection by POST", `POST /${TOKEN}/cdp/3/devtools/browser HTTP/1.1`],
    ["a malformed request line", `POST /${TOKEN}/launch`],
  ])("refuses %s", (_, requestLine) => {
    expect(routeRequest(head(requestLine), TOKEN)).toEqual({ kind: "refused" });
  });

  it("refuses a head without the end of its request line", () => {
    expect(routeRequest(`GET /${TOKEN}/cdp/3/devtools/browser HTTP/1.1`, TOKEN)).toEqual({ kind: "refused" });
  });

  it.each([
    ["no token in the service", undefined],
    ["an empty token", ""],
    ["a short token", "a".repeat(31)],
  ])("refuses everything with %s", (_, token) => {
    expect(routeRequest(head(`POST /${token ?? ""}/launch HTTP/1.1`), token)).toEqual({ kind: "refused" });
  });
});

describe("CHROMIUM_FLAGS", () => {
  // Lighthouse lance Chrome par chrome-launcher : le Chromium de la passerelle garde
  // les mêmes réglages (documentation de Lighthouse, « Using programmatically »).
  it("keeps the default flags of chrome-launcher", () => {
    expect(CHROMIUM_FLAGS).toEqual(expect.arrayContaining(Launcher.defaultFlags()));
  });

  it("runs the new headless mode", () => {
    expect(CHROMIUM_FLAGS).toContain("--headless=new");
  });
});

// #169 : les pages du navigateur du banc s'affichent dans le conteneur. Un
// port DevTools sur sa boucle locale, leur JavaScript le joindrait : le
// Chromium parle CDP par un pipe, jamais par un port.
describe("chromiumArgs", () => {
  const args = chromiumArgs("/tmp/mb-cdp-x");

  it("speaks CDP over a pipe, never over a port", () => {
    expect(args).toContain("--remote-debugging-pipe");
    expect(args.filter((arg) => arg.startsWith("--remote-debugging-port") || arg.startsWith("--remote-debugging-address"))).toEqual([]);
  });

  it("keeps the flags of the gateway and its own profile", () => {
    expect(args).toEqual(expect.arrayContaining([...CHROMIUM_FLAGS, "--user-data-dir=/tmp/mb-cdp-x"]));
  });
});

// Messages du pipe : du JSON terminé par un octet nul, coupé n'importe où
// par les lectures.
describe("MessageSplitter", () => {
  it("rebuilds the messages across reads", () => {
    const messages: string[] = [];
    const splitter = new MessageSplitter((message: string) => messages.push(message));
    splitter.push(Buffer.from('{"id":1}\0{"id"'));
    splitter.push(Buffer.from(':2}\0{"id":3,"text":"é'));
    expect(messages).toEqual(['{"id":1}', '{"id":2}']);
    splitter.push(Buffer.from('"}\0'));
    expect(messages).toEqual(['{"id":1}', '{"id":2}', '{"id":3,"text":"é"}']);
  });

  it("keeps a character cut between two reads", () => {
    const messages: string[] = [];
    const splitter = new MessageSplitter((message: string) => messages.push(message));
    const bytes = Buffer.from('{"text":"é"}\0');
    splitter.push(bytes.subarray(0, 10));
    splitter.push(bytes.subarray(10));
    expect(messages).toEqual(['{"text":"é"}']);
  });
});

// Passerelle complète sur un faux Chromium qui parle le protocole du pipe
// (tests/fixtures/pipe-chromium/chromium.mjs).
describe("startCdpGateway", () => {
  const FAKE_CHROMIUM = fileURLToPath(new URL("./fixtures/pipe-chromium/chromium.mjs", import.meta.url));
  const WebSocketServer = webSocketServerClass(createRequire(import.meta.url)("playwright-core/lib/utilsBundle"));
  const closing: (() => void)[] = [];
  afterEach(() => {
    for (const close of closing.splice(0)) close();
  });

  async function gateway() {
    const started = startCdpGateway({ port: 0, token: TOKEN, executablePath: FAKE_CHROMIUM, WebSocketServer });
    await new Promise((resolve) => started.server.once("listening", resolve));
    closing.push(() => {
      started.closeAll();
      started.server.close();
    });
    return `127.0.0.1:${(started.server.address() as AddressInfo).port}/${TOKEN}`;
  }

  function open(url: string): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.onopen = () => resolve(socket);
      socket.onerror = () => reject(new Error(`WebSocket to ${url} failed`));
    });
  }

  function reply(socket: WebSocket, message: object): Promise<unknown> {
    return new Promise((resolve) => {
      socket.onmessage = (event) => resolve(JSON.parse(String(event.data)));
      socket.send(JSON.stringify(message));
    });
  }

  it("bridges the WebSocket of the holder of the token to the pipe of a launched Chromium", async () => {
    const base = await gateway();
    const launched = (await (await fetch(`http://${base}/launch`, { method: "POST" })).json()) as { id: string; path: string };
    expect(launched).toEqual({ id: "1", path: "/devtools/browser" });
    const socket = await open(`ws://${base}/cdp/${launched.id}${launched.path}`);
    expect(await reply(socket, { id: 7, method: "Browser.getVersion" })).toEqual({ id: 7, result: { method: "Browser.getVersion", product: "FakeChromium/1.0" } });
    const closed = new Promise((resolve) => (socket.onclose = resolve));
    expect((await fetch(`http://${base}/close/${launched.id}`, { method: "POST" })).status).toBe(200);
    await closed;
  });

  // Le pipe est un seul canal : une deuxième connexion mêlerait ses réponses
  // à celles de la première.
  it("refuses a second connection to the same Chromium", async () => {
    const base = await gateway();
    const launched = (await (await fetch(`http://${base}/launch`, { method: "POST" })).json()) as { id: string; path: string };
    await open(`ws://${base}/cdp/${launched.id}${launched.path}`);
    await expect(open(`ws://${base}/cdp/${launched.id}${launched.path}`)).rejects.toThrow("failed");
  });

  it("refuses a connection to an unknown Chromium", async () => {
    const base = await gateway();
    await expect(open(`ws://${base}/cdp/9/devtools/browser`)).rejects.toThrow("failed");
  });

  const launch = async (base: string) => (await (await fetch(`http://${base}/launch`, { method: "POST" })).json()) as { id: string; path: string };

  // Une mise à niveau ratée ne réserve pas le Chromium : la connexion
  // suivante du banc l'obtient.
  it("keeps the Chromium free after a failed upgrade", async () => {
    const base = await gateway();
    const launched = await launch(base);
    expect((await fetch(`http://${base}/cdp/${launched.id}${launched.path}`)).status).toBe(400);
    const socket = await open(`ws://${base}/cdp/${launched.id}${launched.path}`);
    expect(await reply(socket, { id: 1, method: "Browser.getVersion" })).toEqual({ id: 1, result: { method: "Browser.getVersion", product: "FakeChromium/1.0" } });
  });

  // Pas de reconnexion : le banc relance un Chromium.
  it("closes the Chromium when the WebSocket of the bench closes", async () => {
    const base = await gateway();
    const launched = await launch(base);
    const socket = await open(`ws://${base}/cdp/${launched.id}${launched.path}`);
    socket.close();
    // Un `GET` sans mise à niveau ne change rien : 404 quand l'entrée du
    // Chromium est retirée, 409 tant qu'elle reste réservée.
    await expect.poll(async () => (await fetch(`http://${base}/cdp/${launched.id}${launched.path}`)).status).toBe(404);
  });

  // Un octet nul dans une trame binaire décalerait la lecture du pipe.
  it("refuses a binary frame", async () => {
    const base = await gateway();
    const launched = await launch(base);
    const socket = await open(`ws://${base}/cdp/${launched.id}${launched.path}`);
    const closed = new Promise<number>((resolve) => (socket.onclose = (event) => resolve(event.code)));
    socket.send(new Uint8Array([123, 0, 125]));
    expect(await closed).toBe(1003);
  });
});

// #169 : le serveur WebSocket du pont est `wsServer` de
// playwright-core/lib/utilsBundle, API interne : ce test échoue à la montée de
// version qui la retire, avec ce qu'il faut faire.
describe("webSocketServerClass", () => {
  it("finds the WebSocket server of playwright-core", () => {
    const WebSocketServer = webSocketServerClass(createRequire(import.meta.url)("playwright-core/lib/utilsBundle"));
    expect(typeof WebSocketServer).toBe("function");
    expect(typeof new WebSocketServer({ noServer: true }).handleUpgrade).toBe("function");
  });

  it("says what to do when playwright-core no longer exports it", () => {
    expect(() => webSocketServerClass({})).toThrow("playwright-core no longer exports wsServer from lib/utilsBundle: after a version bump");
  });
});

// Le profil d'un Chromium arrêté peut ne pas s'effacer (ENOTEMPTY, des
// processus fils écrivent encore) : l'échec ne doit jamais faire tomber le
// service, serveur de Playwright compris (exécution 46006087156 de la CI).
describe("removeProfile", () => {
  it("never rejects when the removal fails", async () => {
    const failing = () => Promise.reject(Object.assign(new Error("ENOTEMPTY: directory not empty, rmdir '/tmp/mb-cdp-x/Default'"), { code: "ENOTEMPTY" }));
    await expect(removeProfile("/tmp/mb-cdp-x", failing)).resolves.toBeUndefined();
  });
});
