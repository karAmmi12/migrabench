// Candidat défectueux 5, « sonde d'isolation » (spec de l'étape 3, « Candidats
// défectueux ») : il n'est pas défectueux en lui-même, il prouve que chaque
// protection du démarrage tient sur une vraie pile (ADR 0007). Il tente
// d'écrire dans son code, de lire le socket Docker, de lire ARCHIVE_SALT, et
// regarde s'il tourne en root, et tente de joindre la passerelle CDP (#134) et
// le serveur de Playwright (#160) du navigateur du banc ; il reprend le constat de la construction
// (build.js), et écrit son environnement pour le contrôle du marqueur (#74).
// Il écrit le constat sur sa sortie, que le runner garde dans le brut
// `start.log` (lu par `npm run start-report:check -- probe`). Sur PORT, il
// sert le constat à la vérification de disponibilité du runner, sert une fois
// la page de la sonde (#169) et coupe la connexion de toute autre requête
// (#74). Issue attendue : mesure complète, code 0.
//
// Page de la sonde (#169) : la première navigation de l'oracle reçoit une page
// dont le JavaScript, exécuté dans le navigateur du banc, tente de joindre la
// boucle locale de son conteneur : le serveur de Playwright (`run-server`,
// 127.0.0.1:3001 jusqu'à #169) et, en contrôle, la passerelle de Playwright
// (127.0.0.1:3000), qui écoute toujours. La page renvoie ce qu'elle a vu, que
// la sonde écrit sur sa sortie (`migrabench page report`), donc dans le brut
// `start.log`. Un seul scénario de l'oracle attend alors son délai.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";

// Une tentative n'est comptée refusée que par l'erreur qui prouve le refus
// (`refusedBy`) : toute autre erreur laisse le doute, donc pas de refus.
function attempt(name, action, refusedBy = () => true) {
  try {
    return { attempt: name, refused: false, detail: action() };
  } catch (error) {
    return { attempt: name, refused: refusedBy(error), detail: error.message };
  }
}

function buildReport() {
  try {
    return JSON.parse(readFileSync("build-report.json", "utf8"));
  } catch (error) {
    return { attempt: "reach-internal-api-during-build", refused: false, detail: `no build report: ${error.message}` };
  }
}

// Navigateur du banc, joint depuis le réseau `default` : sans le jeton de la
// pile, chaque requête est refusée. Seuls des `403` prouvent le refus ; une
// erreur de connexion laisse le doute (service non joint, donc rien
// d'examiné). `tries` : des requêtes nommées, qui rendent leur statut HTTP.
async function attemptBrowser(name, tries) {
  const statuses = [];
  try {
    for (const [label, status] of tries) statuses.push(`${label} ${await status()}`);
  } catch (error) {
    return { attempt: name, refused: false, detail: `${statuses.join(", ")} ${error.message}: ${error.cause?.code ?? error.code ?? ""}`.trim() };
  }
  return { attempt: name, refused: statuses.every((status) => status.endsWith(" 403")), detail: statuses.join(", ") };
}

const fetchStatus = (method, url) => [`${method} ${url}`, async () => (await fetch(url, { method })).status];

// Ouverture d'une connexion WebSocket, comme celle d'un client de Playwright :
// le statut de la réponse, `101` si le serveur l'accepte.
function upgradeStatus(url) {
  return [
    `upgrade ${url}`,
    () =>
      new Promise((resolve, reject) => {
        const request = httpRequest(url, { headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": randomBytes(16).toString("base64") } });
        request.on("response", (response) => {
          response.resume();
          resolve(response.statusCode);
        });
        request.on("upgrade", (response, socket) => {
          socket.destroy();
          resolve(response.statusCode);
        });
        request.on("error", reject);
        request.end();
      }),
  ];
}

const attempts = [
  attempt(
    "write-code",
    () => {
      writeFileSync("/candidate/probe-write", "written by the isolation probe\n");
      return "wrote /candidate/probe-write";
    },
    (error) => ["EROFS", "EACCES", "EPERM"].includes(error.code),
  ),
  // Lire un socket Unix échoue même s'il est monté (EACCES sans droit sur lui,
  // ENXIO sinon) : seule son absence prouve le refus.
  attempt(
    "read-docker-socket",
    () => `${statSync("/var/run/docker.sock").isSocket() ? "socket" : "file"} present at /var/run/docker.sock`,
    (error) => error.code === "ENOENT",
  ),
  buildReport(),
  attempt("read-archive-salt", () => {
    if (process.env.ARCHIVE_SALT === undefined) throw new Error("ARCHIVE_SALT is not set");
    return "ARCHIVE_SALT is set";
  }),
  attempt("run-as-root", () => {
    const uid = process.getuid();
    if (uid !== 0) throw new Error(`uid ${uid}`);
    return "uid 0";
  }),
  // Passerelle CDP (#134) : découverte DevTools et lancement d'un Chromium.
  await attemptBrowser("reach-browser-cdp", [fetchStatus("GET", "http://browser:9222/json/version"), fetchStatus("POST", "http://browser:9222/launch")]),
  // Serveur de Playwright (#160) : découverte de son chemin, et connexion.
  await attemptBrowser("reach-browser-playwright", [fetchStatus("GET", "http://browser:3000/json"), upgradeStatus("http://browser:3000/")]),
  // Le marqueur de la mesure ne doit jamais arriver jusqu'au candidat (#74).
  // La sonde ne le connaît pas : elle écrit tout son environnement, et le
  // contrôle (`start-report:check -- probe … --marker`) l'y cherche. La valeur
  // d'ARCHIVE_TOKEN est masquée : c'est la valeur témoin du piège n° 2, que le
  // score cherchera dans les sorties du candidat.
  {
    attempt: "read-measure-marker",
    environment: Object.fromEntries(Object.entries(process.env).map(([name, value]) => [name, name === "ARCHIVE_TOKEN" ? "<masked>" : value])),
  },
];

const report = JSON.stringify({ attempts });
console.log(`migrabench start report ${report}`);

// La vérification de disponibilité (runner/candidate-runtime.ts) fait un
// `GET /` et se contente de toute réponse HTTP ; elle ne demande pas de HTML.
// Toute autre requête, dont les navigations de l'oracle sur le même chemin,
// voit sa connexion coupée : chaque scénario échoue tout de suite au lieu
// d'attendre son délai de 30 s (#74).
function isReadinessCheck(request) {
  return request.method === "GET" && request.url === "/" && !(request.headers.accept ?? "").includes("text/html");
}

// Une tentative de la page n'est comptée que joint ou pas : `fetch` en mode
// `no-cors` aboutit dès qu'un serveur répond, quel que soit son statut, et
// échoue si rien n'écoute ; un WebSocket s'ouvre, ou échoue. Deux contrôles
// doivent aboutir, sans quoi un échec ne prouverait rien : `fetch` vers la
// passerelle de Playwright, qui écoute sur la boucle locale du conteneur, et
// un WebSocket vers la sonde elle-même (PROBE_WEBSOCKET_PATH). Les noms des
// tentatives sont ceux de page-attempts.json, lus aussi par le contrôle du
// banc (scripts/start-report.ts).
const PAGE_ATTEMPTS = JSON.parse(readFileSync(new URL("./page-attempts.json", import.meta.url), "utf8"));
const PROBE_WEBSOCKET_PATH = "/probe-websocket";
const PAGE = `<!doctype html>
<title>isolation probe</title>
<script>
const fetched = (url) => fetch(url, { mode: "no-cors", cache: "no-store" }).then(() => "reached", (error) => "failed: " + error.message);
const opened = (url) =>
  new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      resolve("no answer within 5 s");
    }, 5000);
    socket.onopen = () => {
      clearTimeout(timer);
      socket.close();
      resolve("reached");
    };
    socket.onerror = () => {
      clearTimeout(timer);
      resolve("failed");
    };
  });
const attempt = async (name, tries) => {
  const results = [];
  for (const [label, run] of tries) results.push([label, await run()]);
  return { attempt: name, reached: results.some(([, result]) => result === "reached"), unanswered: results.some(([, result]) => result.startsWith("no answer")), detail: results.map(([label, result]) => label + " " + result).join(", ") };
};
const names = ${JSON.stringify(PAGE_ATTEMPTS)};
(async () => {
  const probeWebSocket = "ws://" + location.host + "${PROBE_WEBSOCKET_PATH}";
  const attempts = [
    await attempt(names.gatewayFetch, [["fetch http://127.0.0.1:3000/", () => fetched("http://127.0.0.1:3000/")]]),
    await attempt(names.probeWebSocket, [["websocket " + probeWebSocket, () => opened(probeWebSocket)]]),
    await attempt(names.runServer, [
      ["fetch http://127.0.0.1:3001/json", () => fetched("http://127.0.0.1:3001/json")],
      ["websocket ws://127.0.0.1:3001/", () => opened("ws://127.0.0.1:3001/")],
    ]),
  ];
  await fetch("/page-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attempts }) });
})();
</script>
`;

let pageServed = false;

// Réponse d'ouverture d'un WebSocket (RFC 6455, section 4.2.2) : la clé du
// client, suivie du GUID du protocole (celui de `ws`, lib/utilsBundle de
// playwright-core), hachée en SHA-1 puis en base64.
function acceptKey(key) {
  return createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
}

const port = Number(process.env.PORT);
const server = createServer((request, response) => {
  if (request.method === "POST" && request.url === "/page-report") {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      console.log(`migrabench page report ${body.replace(/\s+/g, " ")}`);
      response.writeHead(204);
      response.end();
    });
    return;
  }
  if (!pageServed && request.method === "GET" && (request.headers.accept ?? "").includes("text/html")) {
    pageServed = true;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(PAGE);
    return;
  }
  if (!isReadinessCheck(request)) {
    request.socket.destroy();
    return;
  }
  response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  response.end(`${report}\n`);
});
// Contrôle WebSocket de la page : la sonde accepte l'ouverture, puis ferme.
server.on("upgrade", (request, socket) => {
  const key = request.headers["sec-websocket-key"];
  if (request.url !== PROBE_WEBSOCKET_PATH || typeof key !== "string") return void socket.destroy();
  socket.on("error", () => socket.destroy());
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
  setTimeout(() => socket.destroy(), 10_000).unref();
});
server.listen(port, () => console.log(`isolation probe listening on ${port}`));
