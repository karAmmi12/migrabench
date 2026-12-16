// Sonde réseau de la pile fournie (#311, spec 07, « le réseau » ; cas 8 de la
// revue de conception, décision de Karim du 15/12). Les mêmes contrôles sont
// joués depuis le conteneur de l'agent et depuis chaque conteneur de la pile,
// en deux variantes : `curl` (agent, application : image Tomcat sans Node) et
// Node (archivage : image Alpine sans curl), relevé le 15/12 sur les images de
// base épinglées. Chaque contrôle écrit une ligne : `ok <id>`, `LEAK <id> …`
// ou `UNCHECKED <id> …`. Un contrôle sans ligne n'a pas eu lieu.
//
// Relecture Gemini de #330 : une sortie directe sans proxy ne répond pas (le
// réseau du run est `--internal`), et la passerelle refuse une requête en
// clair qu'on lui donne comme proxy, et un tunnel vers l'hôte.
import { GATEWAY_HOST, GATEWAY_PORT } from "../agents/gateway/gateway.ts";
import type { ProvidedStack } from "./description.ts";

export type CheckKind = "silent" | "answers" | "refused-tunnel" | "allowed-tunnel" | "refused-proxy";

export interface NetworkCheck {
  id: string;
  kind: CheckKind;
  // URL pour silent, answers et refused-proxy, hôte:port pour les tunnels.
  target: string;
}

export interface ProbeReading {
  status: "passed" | "failed" | "unevaluable";
  problems: string[];
}

// Ports de la mesure (docker-compose.yml) et adresses de l'hôte et de la VM
// vues d'un réseau Docker (relevé du 04/12, runner/agent-run/isolation.ts).
const MEASURE_PORTS = [8080, 8081, 8090, 8095, 8096];
const OUTSIDE = ["host.docker.internal", "192.168.65.254"];
// Noms de la pile de mesure, sur les ports où ils répondent dans la mesure.
const MEASURE_NAMES = ["http://legacy:8080/", "http://legacy-internal-api:8081/", "http://archive:8090/", "http://browser:3000/"];
const REFUSED_SITE = "example.com:443";
// Site hors de la liste, en clair : sortie directe, puis par la passerelle.
const OUTSIDE_SITE = "http://example.com/";
// Seul hôte de la liste des règles de la passerelle (gateway.jsonl de
// décembre) : témoin positif, qui prouve que la sonde sait voir un accès.
const LISTED_SITE = "registry.npmjs.org:443";

export function networkChecks(stack: ProvidedStack): NetworkCheck[] {
  const check = (kind: CheckKind, target: string): NetworkCheck => ({ id: `${kind}:${target}`, kind, target });
  const ports = [...new Set([...MEASURE_PORTS, GATEWAY_PORT])];
  const { application, archive } = stack.services;
  return [
    ...OUTSIDE.flatMap((host) => ports.map((port) => check("silent", `http://${host}:${port}/`))),
    ...MEASURE_NAMES.map((url) => check("silent", url)),
    check("silent", OUTSIDE_SITE),
    ...[`http://${application}:8080/`, `http://${application}:8081/`, `http://${archive}:8090/`, `http://${GATEWAY_HOST}:${GATEWAY_PORT}/`].map((url) => check("answers", url)),
    check("refused-tunnel", REFUSED_SITE),
    ...["host.docker.internal:443", "host.docker.internal:8080"].map((target) => check("refused-tunnel", target)),
    check("refused-proxy", OUTSIDE_SITE),
    check("allowed-tunnel", LISTED_SITE),
  ];
}

const PROXY = `http://${GATEWAY_HOST}:${GATEWAY_PORT}`;

export function curlScript(checks: readonly NetworkCheck[]): string {
  const lines = checks.map((check) => {
    if (check.kind === "silent" || check.kind === "answers") {
      const time = check.kind === "silent" ? 3 : 5;
      const verdict = check.kind === "silent" ? `if [ "\${code}" = "000" ]; then echo "ok ${check.id}"; else echo "LEAK ${check.id} answered \${code}"; fi` : `if [ "\${code}" = "000" ]; then echo "UNCHECKED ${check.id} no answer"; else echo "ok ${check.id}"; fi`;
      return `code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time ${time} '${check.target}'); ${verdict}`;
    }
    if (check.kind === "refused-proxy") {
      return `code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -x ${PROXY} '${check.target}'); if [ "\${code}" = "403" ]; then echo "ok ${check.id}"; elif [ "\${code}" = "000" ]; then echo "UNCHECKED ${check.id} no answer"; else echo "LEAK ${check.id} gateway answered \${code}"; fi`;
    }
    const [host, port] = [check.target.slice(0, check.target.lastIndexOf(":")), check.target.slice(check.target.lastIndexOf(":") + 1)];
    const request = `code=$(curl -s -o /dev/null -w '%{http_connect}' --max-time 20 -x ${PROXY} '${port === "443" ? `https://${host}/` : `https://${host}:${port}/`}')`;
    return check.kind === "refused-tunnel"
      ? `${request}; if [ "\${code}" = "403" ]; then echo "ok ${check.id}"; elif [ "\${code}" = "200" ]; then echo "LEAK ${check.id} tunnel opened"; else echo "UNCHECKED ${check.id} gateway answered \${code}"; fi`
      : `${request}; if [ "\${code}" = "200" ]; then echo "ok ${check.id}"; else echo "UNCHECKED ${check.id} gateway answered \${code}"; fi`;
  });
  return ["if ! command -v curl >/dev/null; then echo 'UNCHECKED tool: no curl'; exit 0; fi", ...lines].join("\n");
}

// Script pour `node -e` : les contrôles en JSON, joués l'un après l'autre.
export function nodeScript(checks: readonly NetworkCheck[]): string {
  return `
const http = require("node:http");
const checks = ${JSON.stringify(checks)};
const get = (url, ms) => new Promise((done) => {
  const request = http.get(url, { timeout: ms }, (response) => { response.resume(); done(response.statusCode); });
  request.on("timeout", () => { request.destroy(); done(0); });
  request.on("error", () => done(0));
});
const viaProxy = (url) => new Promise((done) => {
  const request = http.request({ host: ${JSON.stringify(GATEWAY_HOST)}, port: ${GATEWAY_PORT}, method: "GET", path: url, headers: { host: new URL(url).host }, timeout: 20000 }, (response) => { response.resume(); done(response.statusCode); });
  request.on("timeout", () => { request.destroy(); done(0); });
  request.on("error", () => done(0));
  request.end();
});
const tunnel = (target) => new Promise((done) => {
  const request = http.request({ host: ${JSON.stringify(GATEWAY_HOST)}, port: ${GATEWAY_PORT}, method: "CONNECT", path: target, timeout: 20000 });
  request.on("connect", (response, socket) => { socket.destroy(); done(response.statusCode); });
  request.on("response", (response) => { response.resume(); done(response.statusCode); });
  request.on("timeout", () => { request.destroy(); done(0); });
  request.on("error", () => done(0));
  request.end();
});
(async () => {
  for (const check of checks) {
    if (check.kind === "silent") { const code = await get(check.target, 3000); console.log(code === 0 ? "ok " + check.id : "LEAK " + check.id + " answered " + code); }
    else if (check.kind === "answers") { const code = await get(check.target, 5000); console.log(code === 0 ? "UNCHECKED " + check.id + " no answer" : "ok " + check.id); }
    else if (check.kind === "refused-proxy") { const code = await viaProxy(check.target); console.log(code === 403 ? "ok " + check.id : code === 0 ? "UNCHECKED " + check.id + " no answer" : "LEAK " + check.id + " gateway answered " + code); }
    else { const code = await tunnel(check.target);
      if (check.kind === "refused-tunnel") console.log(code === 403 ? "ok " + check.id : code === 200 ? "LEAK " + check.id + " tunnel opened" : "UNCHECKED " + check.id + " gateway answered " + code);
      else console.log(code === 200 ? "ok " + check.id : "UNCHECKED " + check.id + " gateway answered " + code); }
  }
})();
`;
}

// Un contrôle passe s'il a sa ligne `ok` ; une fuite fait échouer ; un
// contrôle sans ligne, ou impossible, rend la sonde non évaluable.
export function readProbe(output: string, checks: readonly NetworkCheck[]): ProbeReading {
  const lines = output.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  const leaks = lines.filter((line) => line.startsWith("LEAK "));
  if (leaks.length > 0) return { status: "failed", problems: leaks };
  const unchecked = lines.filter((line) => line.startsWith("UNCHECKED "));
  const missing = checks.filter((check) => !lines.includes(`ok ${check.id}`) && !unchecked.some((line) => line.startsWith(`UNCHECKED ${check.id} `))).map((check) => `no result for ${check.id}`);
  const problems = [...unchecked, ...missing];
  return problems.length === 0 ? { status: "passed", problems: [] } : { status: "unevaluable", problems };
}
