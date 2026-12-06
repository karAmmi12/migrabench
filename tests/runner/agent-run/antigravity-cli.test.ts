// Adaptateur d'Antigravity CLI pour `migrabench agent-run` (spec de l'étape
// 6, « Outils, modèles et accès » ; revue de conception de #235, validée par
// Karim le 04/12 avec ses corrections).
//
// FIXTURE CONSTRUITE d'après la documentation d'Antigravity CLI, page
// https://antigravity.google/docs/cli/headless, lue le 04/12 : « Every line is
// an event object whose `event` field names its type » ; un `init`, des
// `step_update` (`step_type` `user_input`, `agent_response`, `tool`,
// `checkpoint` ; `state` `ACTIVE` puis `DONE`), un `result` de la forme du
// JSON (`status`, `error` en cas d'échec, `usage`). Le seul vrai flux versionné
// est celui de la sonde sans réseau (fixtures/agent-probes/antigravity-cli/),
// sans réponse du modèle ; le run de contrôle de #235 donnera un vrai journal
// complet, qui remplacera cette fixture.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ANTIGRAVITY_CLI } from "../../../runner/agents/antigravity-cli.ts";
import { configurationFile } from "../../score/agent-records.ts";

const FREE_KEY = configurationFile("antigravity-cli-without-framing", "candidates/antigravity-cli-without-framing", "results/campaigns/x.json", {}, {
  tool: "antigravity-cli",
  model: "gemini-4-hydrogen-high",
  annexModels: [],
  effort: "high",
  access: { mode: "api-key", offer: "AI Studio, offre gratuite, projet sans facturation" },
});
// Le témoin de l'issue : une entreprise, clé payante, modèle plus fort, sans
// rien changer à l'adaptateur (B3 : même mode d'accès, autre facturation).
const PAID_KEY = { ...FREE_KEY, model: "gemini-4-neon-xhigh", effort: "xhigh", access: { mode: "api-key" as const, offer: "Gemini API, clé payante d'entreprise" } };

const event = (name: string, payload: Record<string, unknown>) => JSON.stringify({ event: name, conversation_id: "c0ffee00-0000-4000-8000-000000000000", [name]: payload });
const INIT = event("init", { cwd: "/work", tools: ["run_command"], permission_mode: "always-proceed", model: "gemini-4-hydrogen-high" });
const ANSWER = event("step_update", { step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "Je commence.", usage: { input_tokens: 10, output_tokens: 5 } });
const result = (status: string, error?: string) => event("result", { status, response: "", duration_seconds: 1.5, num_turns: 1, ...(error === undefined ? {} : { error }), usage: { input_tokens: 10, output_tokens: 5, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 15 } });
const journal = (...lines: string[]) => `${lines.join("\n")}\n`;
// Texte d'une erreur de quota : code et statut de la documentation de l'API
// Gemini (aistudio.google.com/docs/rate-limits, lue le 04/12 : « the API
// returns a `429 RESOURCE_EXHAUSTED` error »). La forme du message d'agy n'est
// pas documentée.
const QUOTA = "429 RESOURCE_EXHAUSTED: quota exceeded";

describe("the command and the container of Antigravity CLI", () => {
  it("passes the model and the effort of the configuration, without any question, its log out of reach of the agent (A3, A4, C1, C2)", () => {
    expect(ANTIGRAVITY_CLI.command("Migrez.", FREE_KEY)).toEqual([
      "agy",
      "-p",
      "Migrez.",
      "--model",
      "gemini-4-hydrogen-high",
      "--effort",
      "high",
      "--dangerously-skip-permissions",
      "--output-format",
      "stream-json",
      "--log-file",
      "/dev/stderr",
      "--settings",
      JSON.stringify({ modelProvider: "gemini", enableTerminalSandbox: false }),
    ]);
  });

  it("is configured with a paid enterprise key by the configuration alone: the same api-key mode (witness of the issue, B3)", () => {
    expect(ANTIGRAVITY_CLI.command("Migrez.", PAID_KEY)).toEqual(expect.arrayContaining(["gemini-4-neon-xhigh", "xhigh"]));
    expect(ANTIGRAVITY_CLI.credentials(PAID_KEY.access.mode)).toEqual({ passed: ["GEMINI_API_KEY"], refused: ["AGY_ADC_AUTH", "GOOGLE_GEMINI_BASE_URL"] });
  });

  // G7 de #237, validée par Karim le 05/12 : Gemini 3.5 Flash Lite n'est pas
  // dans la liste d'Antigravity CLI 1.5.24. La forme de `customModelsConfig`
  // est celle que la sonde hors réseau versionnée a acceptée
  // (fixtures/agent-probes/antigravity-cli/flash-lite-offline-20261206/ : une
  // table nommée, `modelName` sans adresse de base), pas celle de la page de
  // réglages.
  it("declares a custom model from the configuration, and always passes the effort (G7 of #237)", () => {
    const flashLite = { ...FREE_KEY, model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite", customModel: true as const };
    const command = ANTIGRAVITY_CLI.command("Migrez.", flashLite);

    expect(command.slice(0, 7)).toEqual(["agy", "-p", "Migrez.", "--model", "gemini-3.5-flash-lite", "--effort", "high"]);
    expect(JSON.parse(command.at(-1) as string)).toEqual({
      modelProvider: "gemini",
      enableTerminalSandbox: false,
      customModelsConfig: { customModels: { "gemini-3.5-flash-lite": { modelName: "gemini-api://gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite" } } },
    });
    expect(ANTIGRAVITY_CLI.canDeclareCustomModel).toBe(true);
  });

  it("refuses the subscription, which cannot sign in inside the container, and the local mode (B3)", () => {
    expect(() => ANTIGRAVITY_CLI.credentials("subscription")).toThrow("not supported: interactive sign-in and keyring, impossible in the container");
    expect(() => ANTIGRAVITY_CLI.credentials("local")).toThrow("local");
  });

  it("labels the key in the versioned journals", () => {
    expect(ANTIGRAVITY_CLI.secretLabels).toEqual({ GEMINI_API_KEY: "<API_KEY>" });
  });
});

describe("the reading of the journal of Antigravity CLI", () => {
  it("reads a session opened and an answer of the model; without the log of the tool, no access (D1, B2)", () => {
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER, result("SUCCESS")))).toEqual({ started: true, modelAnswered: true });
  });

  it("reads the access in the real log of the tool, and leaves unknown a method never seen; the first line holds (B2)", () => {
    const toolLog = readFileSync("fixtures/agent-probes/antigravity-cli/no-network-20261204/tool.log", "utf8");
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER), { toolLog })).toMatchObject({ access: "api-key", accessSeen: "gemini_api_key" });
    const other = "I1204 auth.go:157] ChainedAuth: authenticated via oauth_personal (effective: oauth_personal)\n";
    const unknown = ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER), { toolLog: `${other}${toolLog}` });
    expect([unknown.access, unknown.accessSeen]).toEqual([undefined, "oauth_personal"]);
  });

  it("reads the real stream of the probe without network: a session opened, error steps that are no answer, no quota (fixtures/agent-probes/antigravity-cli)", () => {
    const probe = readFileSync("fixtures/agent-probes/antigravity-cli/no-network-20261204/session.jsonl", "utf8");
    expect(ANTIGRAVITY_CLI.readSession(probe)).toEqual({ started: true, modelAnswered: false });
  });

  it("reads a session that never opened: no init event, an empty journal, a line that is not JSON", () => {
    expect(ANTIGRAVITY_CLI.readSession("")).toEqual({ started: false, modelAnswered: false });
    expect(ANTIGRAVITY_CLI.readSession(journal(ANSWER, result("SUCCESS"))).started).toBe(false);
    expect(ANTIGRAVITY_CLI.readSession("GEMINI_API_KEY is not set\n").started).toBe(false);
  });

  it("does not count a step still active, nor a tool step, as an answer of the model", () => {
    const active = event("step_update", { step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Je" });
    const tool = event("step_update", { step_index: 1, state: "DONE", step_type: "tool", tool_name: "run_command" });
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, active, tool)).modelAnswered).toBe(false);
  });

  it("reads a quota error of the tool after the first answer, and before it (D2)", () => {
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER, result("ERROR", QUOTA)))).toMatchObject({ modelAnswered: true, usageLimit: true });
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, result("ERROR", QUOTA)))).toMatchObject({ modelAnswered: false, usageLimit: true });
  });

  it("never reads a quota error in the words of the agent, nor in an error of another kind (D2, D3)", () => {
    const said = event("result", { status: "SUCCESS", response: QUOTA, num_turns: 1 });
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER, said)).usageLimit).toBeUndefined();
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER, result("ERROR", "invalid model selection"))).usageLimit).toBeUndefined();
    // « 429 » seul n'est pas un quota : un nombre de lignes, une taille, un identifiant.
    expect(ANTIGRAVITY_CLI.readSession(journal(INIT, ANSWER, result("ERROR", "request too large: 429 lines over the limit"))).usageLimit).toBeUndefined();
  });
});
