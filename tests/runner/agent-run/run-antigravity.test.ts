// `agent-run` pour Antigravity CLI (#235 ; revue de conception validée par
// Karim le 04/12, points B2 et C2), sur l'hôte factice. Le journal de l'outil
// est la vraie sortie d'erreur de la sonde hors réseau
// (fixtures/agent-probes/antigravity-cli/no-network-20261204/tool.log, commit
// 873cf66 après rebase) : il nomme l'accès. Le flux est construit d'après la documentation
// (voir antigravity-cli.test.ts) : la sonde, sans réseau, n'a pas de réponse
// du modèle.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { prerequisiteProblems } from "../../../runner/agent-run/plan.ts";
import { agentRun } from "../../../runner/agent-run/run.ts";
import { ANTIGRAVITY_CLI } from "../../../runner/agents/antigravity-cli.ts";
import type { ConfigurationFile } from "../../../score/configuration.ts";
import { geminiRelay } from "../../score/relay-fixtures.ts";
import { configuration, DEV_KIT, fakeHost, type FakeHost, readJson } from "./fake-host.ts";

const ID = "antigravity-cli-without-framing";
const DIRECTORY = `candidates/${ID}`;
const KEY = "AIzaFakeKeyOfTheTest000000000000000000";
const PROBE_LOG = readFileSync("fixtures/agent-probes/antigravity-cli/no-network-20261204/tool.log", "utf8");
const file = (): ConfigurationFile =>
  configuration({ id: ID, directory: DIRECTORY, tool: "antigravity-cli", model: "gemini-4-hydrogen-high", apiModel: "gemini-4-hydrogen", annexModels: [], effort: "high", access: { mode: "api-key", offer: "AI Studio, offre gratuite, projet sans facturation" }, kit: DEV_KIT });

const event = (name: string, payload: Record<string, unknown>) => JSON.stringify({ event: name, conversation_id: "c0ffee00-0000-4000-8000-000000000000", [name]: payload });
const JOURNAL = `${[
  event("init", { cwd: "/work", tools: [], permission_mode: "always-proceed", model: "gemini-4-hydrogen-high" }),
  event("step_update", { step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "Fait." }),
  event("result", { status: "SUCCESS", response: "Fait.", duration_seconds: 1.5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 15 } }),
].join("\n")}\n`;

let host: FakeHost;
afterEach(() => host.dispose());

function start(stderr: string) {
  host = fakeHost({ env: { GEMINI_API_KEY: KEY }, gatewayLog: geminiRelay(), agent: { journal: JOURNAL, stderr } });
  writeFileSync(join(host.root, `results/configurations/${ID}.json`), JSON.stringify(file()));
  return agentRun(host, { mode: "counted", configuration: ID, run: "run-01" });
}
const RUN = `${DIRECTORY}/run-01`;

describe("a run of Antigravity CLI", () => {
  it("keeps the key out of the container of the agent, and versions the log of the tool beside the journal (#256, A5; C2)", async () => {
    const result = await start(`${PROBE_LOG}${KEY}\n`);

    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" }, runDir: RUN });
    const agent = host.calls.find((call) => call.startsWith("docker run "))!;
    expect(agent).toContain("-e GEMINI_API_KEY=placeholder-api-key");
    expect(agent).toContain("-e GOOGLE_GEMINI_BASE_URL=http://gateway:8080");
    expect(agent).not.toContain("-e GEMINI_API_KEY ");
    expect(agent).toContain("--log-file /dev/stderr");
    const log = readFileSync(join(host.root, `${RUN}/provenance/tool.log`), "utf8");
    expect(log).toContain("ChainedAuth: authenticated via gemini_api_key");
    expect(log).not.toContain(KEY);
    const journal = readFileSync(join(host.root, `${RUN}/provenance/session.jsonl`), "utf8");
    expect(journal).toContain('"conversation_id":"<SESSION_ID>"');
    expect(journal).not.toContain("c0ffee00-0000-4000-8000-000000000000");
    expect(readJson<object>(host, `${RUN}/provenance/agent-run.json`)).toMatchObject({ toolLog: { file: "tool.log" } });
  });

  it("counts a run whose log of the tool names no access: the gateway set it (#256, A5, closes B2)", async () => {
    expect(await start(PROBE_LOG.split("\n").filter((line) => !line.includes("authenticated via")).join("\n"))).toMatchObject({ outcome: { kind: "run" } });
  });
});

describe("the control configuration of Antigravity CLI", () => {
  const control = JSON.parse(readFileSync("fixtures/control-runs/antigravity-cli-development.json", "utf8")) as ConfigurationFile;
  const claude = JSON.parse(readFileSync("fixtures/control-runs/claude-code-development.json", "utf8")) as ConfigurationFile;

  it("declares the model, the effort and the key of ADR 0012, on the kit of the Claude Code control run", () => {
    expect(control).toMatchObject({ tool: "antigravity-cli", model: "gemini-4-hydrogen-high", apiModel: "gemini-4-hydrogen", effort: "high", access: { mode: "api-key" }, kit: claude.kit });
  });

  it("is accepted by the prerequisites of agent-run with the key in the shell, refused without it", () => {
    const image = { present: true, dockerfileDigest: "sha256:x" };
    expect(prerequisiteProblems(ANTIGRAVITY_CLI, control, { env: { GEMINI_API_KEY: KEY }, image, dockerfileDigest: "sha256:x" })).toEqual([]);
    expect(prerequisiteProblems(ANTIGRAVITY_CLI, control, { env: {}, image, dockerfileDigest: "sha256:x" })).toEqual([expect.stringContaining("GEMINI_API_KEY is not set")]);
  });
  // ADR 0013 : le run de contrôle de Google sur Flash Lite, au kit de la
  // campagne, celui du run de contrôle de Claude Code sur prompts/as-is.
  it("declares Gemini 3.5 Flash Lite as a custom model on the as-is kit, accepted by agent-run (ADR 0013)", () => {
    const flashLite = JSON.parse(readFileSync("fixtures/control-runs/antigravity-cli-flash-lite-as-is.json", "utf8")) as ConfigurationFile;
    const asIs = JSON.parse(readFileSync("fixtures/control-runs/claude-code-as-is.json", "utf8")) as ConfigurationFile;
    const image = { present: true, dockerfileDigest: "sha256:x" };

    expect(flashLite).toMatchObject({ tool: "antigravity-cli", model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite", customModel: true, effort: "high", access: { mode: "api-key" }, kit: asIs.kit });
    expect(prerequisiteProblems(ANTIGRAVITY_CLI, flashLite, { env: { GEMINI_API_KEY: KEY }, image, dockerfileDigest: "sha256:x" })).toEqual([]);
    expect(ANTIGRAVITY_CLI.command("Migrez.", flashLite).at(-1)).toContain('"customModels":{"gemini-3.5-flash-lite":{"modelName":"gemini-api://gemini-3.5-flash-lite"');
  });
});
