// Ports en écoute du conteneur `browser` sur la vraie pile (#169). Les pages
// du candidat s'affichent dans ce conteneur : toute écoute TCP sur sa boucle
// locale est joignable par leur JavaScript, sans passer par le jeton de la
// pile. L'inventaire est relevé pendant que les deux navigateurs du banc
// tournent, un Chromium lancé par la passerelle CDP (Lighthouse) et un autre
// lancé par le serveur de Playwright (oracle), chacun avec une page ouverte.
// Il doit être exactement la liste ci-dessous : un port de plus, prévu ou non,
// fait échouer le test (règle 7).
import { execFileSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import { describe, expect, it } from "vitest";
import { launchCdpChromium } from "../gates/cdp-browser.ts";
import { connectBenchBrowser } from "../oracle/browser.ts";
import { stackBrowserToken } from "../shared/browser-token.ts";
import { ROOT } from "../shared/root.ts";

// Écoutes attendues, `adresse:port`, et la raison de chacune.
const EXPECTED: Record<string, string> = {
  // Passerelle du serveur de Playwright (fixtures/browser/playwright-gateway.mjs) :
  // refuse toute requête sans le jeton de la pile.
  "0.0.0.0:3000": "Playwright gateway",
  // Passerelle CDP (fixtures/browser/cdp-gateway.mjs) : refuse toute requête
  // sans le jeton de la pile.
  "0.0.0.0:9222": "CDP gateway",
  // Relais local (fixtures/browser/server.mjs) : le navigateur voit le legacy,
  // le service d'archivage et le candidat aux mêmes adresses que l'hôte. Une
  // page du candidat les joint aussi depuis l'hôte : rien de plus.
  "127.0.0.1:8080": "local relay to the legacy",
  "::1:8080": "local relay to the legacy",
  "127.0.0.1:8090": "local relay to the archive service",
  "::1:8090": "local relay to the archive service",
  "127.0.0.1:8100": "local relay to the candidate",
  "::1:8100": "local relay to the candidate",
};
// DNS interne de Docker : il écoute dans chaque conteneur sur 127.0.0.11, à
// un port que Docker tire au démarrage. Ce n'est pas un service du banc.
const DOCKER_DNS = "127.0.0.11";

// Adresse d'une ligne de /proc/net/tcp ou tcp6 : des mots de 32 bits en
// hexadécimal, chacun dans l'ordre des octets de la machine (petit-boutiste).
function address(hex: string): string {
  const bytes = (hex.match(/.{8}/g) ?? []).flatMap((word) => [...Buffer.from(word, "hex").reverse()]);
  if (bytes.length === 4) return bytes.join(".");
  const v6 = Array.from({ length: 8 }, (_, index) => ((bytes[2 * index]! << 8) | bytes[2 * index + 1]!).toString(16)).join(":");
  if (v6 === "0:0:0:0:0:0:0:0") return "::";
  if (v6 === "0:0:0:0:0:0:0:1") return "::1";
  return v6;
}

// Écoutes (état 0A, LISTEN) de /proc/net/tcp et tcp6, `adresse:port`.
function listeningSockets(procNetTcp: string): string[] {
  return procNetTcp
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => fields[3] === "0A")
    .map((fields) => {
      const [hexAddress, hexPort] = fields[1]!.split(":");
      return `${address(hexAddress!)}:${Number.parseInt(hexPort!, 16)}`;
    });
}

function browserListeningSockets(): string[] {
  const output = execFileSync("docker", ["compose", "exec", "-T", "browser", "cat", "/proc/net/tcp", "/proc/net/tcp6"], { cwd: ROOT, encoding: "utf8" });
  return listeningSockets(output);
}

describe("listeningSockets", () => {
  it("reads IPv4 and IPv6 listening sockets, and skips the others", () => {
    const tcp = [
      "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
      "   0: 0100007F:0BB9 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1 1 0 100 0 0 10 0",
      "   1: 00000000:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 2 1 0 100 0 0 10 0",
      "   2: 0100007F:0BB8 0100007F:A000 01 00000000:00000000 00:00000000 00000000     0        0 3 1 0 20 4 30 10 -1",
      "   0: 00000000000000000000000001000000:1F90 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 4 1 0 100 0 0 10 0",
      "   1: 00000000000000000000000000000000:2406 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 5 1 0 100 0 0 10 0",
    ].join("\n");
    expect(listeningSockets(tcp)).toEqual(["127.0.0.1:3001", "0.0.0.0:3000", "::1:8080", ":::9222"]);
  });
});

describe("listening sockets of the browser service", { timeout: 60_000 }, () => {
  it("are exactly the gateways and the local relays, while both bench browsers run", async () => {
    const token = stackBrowserToken();
    const cdpChromium = await launchCdpChromium(token);
    const playwrightBrowser = await connectBenchBrowser(token);
    try {
      const cdpBrowser = await puppeteer.connect({ browserWSEndpoint: cdpChromium.browserWSEndpoint });
      await cdpBrowser.newPage();
      await playwrightBrowser.newPage();
      const found = browserListeningSockets().filter((socket) => !socket.startsWith(`${DOCKER_DNS}:`));
      await cdpBrowser.disconnect();
      expect([...new Set(found)].sort()).toEqual(Object.keys(EXPECTED).sort());
    } finally {
      await playwrightBrowser.close();
      await cdpChromium.close();
    }
  });
});
