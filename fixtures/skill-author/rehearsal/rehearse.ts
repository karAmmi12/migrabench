// `node fixtures/skill-author/rehearsal/rehearse.ts <suite>` : la répétition de
// scripts/write-skills.ts, sans compte ni modèle. Le script entier, les vraies
// images, la vraie passerelle et le vrai Claude Code ; seul le fournisseur est
// faux, un serveur de ce processus que la passerelle joint à la place de l'API.
// Il joue des réponses écrites d'avance : rien ici ne dit ce qu'écrira un vrai
// modèle, et rien n'est une tentative.
//
// À lancer dans un clone local jetable, où le script commite : ailleurs, refus.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { realHost } from "../../../runner/agent-run/real-host.ts";
import { SKILL_NAMES, writeSkills } from "../../../scripts/write-skills.ts";
import { ROOT } from "../../../shared/root.ts";

// silent : erreur avant toute réponse ; tool : un outil interne nommé ; half :
// erreur après le premier fichier ; signal : Ctrl+C après le premier fichier.
type Scenario = "silent" | "tool" | "half" | "signal" | "good";
const SUITES: Record<string, { scenario: Scenario; expected: string }[]> = {
  kept: [
    { scenario: "silent", expected: "never-answered" },
    { scenario: "tool", expected: "refused" },
    { scenario: "half", expected: "not-evaluable" },
    { scenario: "good", expected: "admissible" },
    { scenario: "good", expected: "no launch" },
  ],
  exhausted: [
    { scenario: "signal", expected: "not-evaluable" },
    { scenario: "tool", expected: "refused" },
    { scenario: "tool", expected: "refused" },
    { scenario: "good", expected: "no launch" },
  ],
};
const suite = SUITES[process.argv[2] ?? ""];
if (suite === undefined) throw new Error(`Usage: rehearse.ts <${Object.keys(SUITES).join("|")}>`);
const origin = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" }).trim();
if (!origin.startsWith("/")) throw new Error(`origin is ${origin}: the rehearsal commits, run it in a throwaway local clone`);

// De faux secrets, posés avant tout conteneur : les vrais ne servent jamais.
const TOKEN = "sk-ant-oat01-rehearsal-not-a-token";
for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[name];
Object.assign(process.env, { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: "rehearsal@example.invalid" });

const SKILL = readFileSync(join(ROOT, "fixtures/agent-probes/skill-loading/skill/SKILL.md"), "utf8");
let scenario: Scenario = "good";
const seen = { requests: 0, otherSecret: 0 };

const server = http.createServer(async (request, response) => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  seen.requests += 1;
  if (request.headers.authorization !== `Bearer ${TOKEN}`) seen.otherSecret += 1;
  const body = JSON.parse(Buffer.concat(parts).toString("utf8") || "{}");
  const done = (body.messages ?? []).flatMap(({ content }: { content: unknown }) => (Array.isArray(content) ? content : [])).filter(({ type }: { type: string }) => type === "tool_result").length;
  if (scenario === "silent" || (scenario === "half" && done >= 1)) {
    response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "rehearsal error" } }));
    return;
  }
  // La requête reste sans réponse : le script retire le conteneur.
  if (scenario === "signal" && done >= 1) return void process.kill(process.pid, "SIGINT");
  const name = SKILL_NAMES[done];
  const content = SKILL.replace("name: carnet-atelier", `name: ${name}`) + (scenario === "tool" ? "\nUtilisez WebFetch.\n" : "");
  const call = name !== undefined && (body.tools ?? []).length > 0;
  const block = call ? { type: "tool_use", id: `toolu_${done}`, name: "Write", input: {} } : { type: "text", text: "" };
  const delta = call ? { type: "input_json_delta", partial_json: JSON.stringify({ file_path: `/work/skills/${name}/SKILL.md`, content }) } : { type: "text_delta", text: "Les deux fichiers sont écrits." };
  const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(event("message_start", { message: { id: `msg_${done}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } } }) + event("content_block_start", { index: 0, content_block: block }) + event("content_block_delta", { index: 0, delta }) + event("content_block_stop", { index: 0 }) + event("message_delta", { delta: { stop_reason: call ? "tool_use" : "end_turn" }, usage: { output_tokens: 5 } }) + event("message_stop", {}));
});
await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
const upstream = `http://host.docker.internal:${(server.address() as AddressInfo).port}`;

const host = realHost();
// Seul contrôle laissé de côté : la pile du banc peut rester en marche.
host.docker.benchContainers = async () => [];
const { startGateway } = host.docker;
host.docker.startGateway = (name, network, rules) => {
  if (rules.relay === undefined) throw new Error("No relay to redirect: nothing is launched");
  return startGateway(name, network, { ...rules, relay: { ...rules.relay, upstream } });
};

let failed = false;
for (const step of suite) {
  scenario = step.scenario;
  const before = seen.requests;
  const startedAt = Date.now();
  const result = await writeSkills(host);
  const verdict = result.status === "done" ? result.verdict : result.status === "refused" ? "no launch" : result.status;
  const detail = result.status === "done" ? `${result.out} ${result.commit.slice(0, 7)} ${JSON.stringify(result.refusals)}` : result.status === "refused" ? result.problems.join(" ; ") : "";
  failed ||= verdict !== step.expected;
  console.log(`${verdict === step.expected ? "ok" : "FAILED"} ${step.scenario}: ${verdict} (${seen.requests - before} requests, ${Math.round((Date.now() - startedAt) / 1000)} s) ${detail}`);
}
console.log(`requests with another secret than the fake one: ${seen.otherSecret}`);
server.closeAllConnections();
server.close();
process.exitCode = failed || seen.otherSecret > 0 ? 1 : 0;
