// Adaptateur de Claude Code pour `migrabench agent-run` (spec de l'étape 6,
// « `migrabench agent-run` » et « Exigence entreprise » ; revue de conception
// de #234, validée par Karim le 04/12, points A4, C2 et C3).
//
// Journal : le vrai journal du candidat d'essai (Claude Code 2.1.332, #126),
// et des variantes dérivées de lui, chacune décrite à sa construction.
import { describe, expect, it } from "vitest";
import { CLAUDE_CODE, relayNetwork } from "../../../runner/agents/claude-code.ts";
import { CONTROL_JOURNAL, configurationFile, INTERRUPTED_JOURNAL, TRIAL_JOURNAL } from "../../score/agent-records.ts";

const SUBSCRIPTION = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", "results/campaigns/x.json");
// Le témoin de l'issue : la même configuration, en mode clé d'API, sans
// rien changer à l'adaptateur.
const API_KEY = { ...SUBSCRIPTION, access: { mode: "api-key" as const, offer: "Anthropic API, entreprise" }, model: "claude-opus-5-5", effort: "xhigh" };

// Lignes du vrai journal, avec une modification décrite par l'appelant.
function derived(edit: (lines: Record<string, unknown>[]) => Record<string, unknown>[]): string {
  const lines = TRIAL_JOURNAL.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as Record<string, unknown>);
  return `${edit(lines).map((line) => JSON.stringify(line)).join("\n")}\n`;
}

// FIXTURE CONSTRUITE d'après la documentation de Claude Code (page `errors`,
// lue le 04/12 : « You've hit your session limit » ; page `headless` : « When
// a failure happens inside the run [...] Claude Code prints the failure as
// the result on stdout »). Aucun vrai journal ne montre encore cette ligne ;
// ses champs sont ceux de la ligne `result` du vrai journal.
const usageLimitResult = (result: Record<string, unknown>) => ({ ...result, is_error: true, subtype: "error_during_execution", result: "You've hit your session limit · resets 3pm" });

describe("the command and the container of Claude Code", () => {
  it("passes the model and the effort read in the configuration, the prompt last option, without any question (A4)", () => {
    expect(CLAUDE_CODE.command("Migrez.", SUBSCRIPTION)).toEqual(["claude", "-p", "Migrez.", "--model", "claude-sonnet-5-5", "--effort", "high", "--permission-mode", "bypassPermissions", "--output-format", "stream-json", "--verbose"]);
  });

  it("is configured in API key mode by the configuration alone (witness of the issue)", () => {
    expect(CLAUDE_CODE.command("Migrez.", API_KEY)).toContain("claude-opus-5-5");
    expect(CLAUDE_CODE.credentials(API_KEY.access.mode)).toEqual({ passed: ["ANTHROPIC_API_KEY"], refused: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"] });
    expect(CLAUDE_CODE.credentials(SUBSCRIPTION.access.mode)).toEqual({ passed: ["CLAUDE_CODE_OAUTH_TOKEN"], refused: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] });
  });

  it("refuses the local access mode, which Claude Code does not offer", () => {
    expect(() => CLAUDE_CODE.credentials("local")).toThrow("local");
  });
});

describe("the reading of the journal of Claude Code", () => {
  it("reads the real journal: a session opened with the subscription, the version, an answer of the model, no usage limit", () => {
    expect(CLAUDE_CODE.readSession(TRIAL_JOURNAL)).toEqual({ started: true, access: "subscription", accessSeen: "none", toolVersion: "2.1.332", modelAnswered: true });
  });

  it("reads the journals of the control runs of #234: the complete run, and the partial journal of the interruption", () => {
    expect(CLAUDE_CODE.readSession(CONTROL_JOURNAL)).toEqual({ started: true, access: "subscription", accessSeen: "none", toolVersion: "2.1.332", modelAnswered: true });
    expect(CLAUDE_CODE.readSession(INTERRUPTED_JOURNAL)).toMatchObject({ started: true, access: "subscription", modelAnswered: true });
  });

  it("reads a session that never opened: no init line, or an empty journal (C2)", () => {
    expect(CLAUDE_CODE.readSession("")).toEqual({ started: false, modelAnswered: false });
    expect(CLAUDE_CODE.readSession(derived((lines) => lines.filter((line) => line["subtype"] !== "init"))).started).toBe(false);
    expect(CLAUDE_CODE.readSession("Not logged in · Please run /login\n").started).toBe(false);
  });

  it("reads the access from apiKeySource, and leaves unknown a value never seen (A4)", () => {
    const withSource = (source: string) => derived((lines) => lines.map((line) => (line["subtype"] === "init" ? { ...line, apiKeySource: source } : line)));
    expect(CLAUDE_CODE.readSession(withSource("ANTHROPIC_API_KEY"))).toMatchObject({ access: "api-key", accessSeen: "ANTHROPIC_API_KEY" });
    const unknown = CLAUDE_CODE.readSession(withSource("apiKeyHelper"));
    expect([unknown.access, unknown.accessSeen]).toEqual([undefined, "apiKeyHelper"]);
  });

  it("reads a usage limit after the first answer of the model, and before it (C3)", () => {
    const after = derived((lines) => lines.map((line) => (line["type"] === "result" ? usageLimitResult(line) : line)));
    expect(CLAUDE_CODE.readSession(after)).toMatchObject({ modelAnswered: true, usageLimit: true });
    const before = derived((lines) => lines.filter((line) => line["type"] !== "assistant" && line["type"] !== "user").map((line) => (line["type"] === "result" ? usageLimitResult(line) : line)));
    expect(CLAUDE_CODE.readSession(before)).toMatchObject({ modelAnswered: false, usageLimit: true });
  });

  it("never reads a usage limit in the words of the agent: the result must be an error of the tool", () => {
    const said = derived((lines) => lines.map((line) => (line["type"] === "result" ? { ...line, result: "You've hit your session limit" } : line)));
    expect(CLAUDE_CODE.readSession(said).usageLimit).toBeUndefined();
  });
});

describe("Claude Code behind the relay of the bench gateway (#256, A1 and A5)", () => {
  it("talks to the gateway, which alone gets the secret of the declared access", () => {
    const { env, rules } = relayNetwork(SUBSCRIPTION);

    expect(env).toEqual({ ANTHROPIC_BASE_URL: "http://gateway:8080", HTTP_PROXY: "http://gateway:8080", HTTPS_PROXY: "http://gateway:8080", NO_PROXY: "gateway", CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-placeholder" });
    // Aucun tunnel vers l'API du modèle.
    expect(rules).toEqual({ connect: ["registry.npmjs.org:443"], relay: { api: "anthropic", upstream: "https://api.anthropic.com", name: "claude-sonnet-5-5", annex: SUBSCRIPTION.annexModels, effort: "high", credential: { variable: "CLAUDE_CODE_OAUTH_TOKEN", header: "authorization" } } });
  });

  it("relays an API key the same way, in its own header, by the configuration alone", () => {
    const { env, rules } = relayNetwork(API_KEY);

    expect(env).toMatchObject({ ANTHROPIC_API_KEY: "sk-ant-api03-placeholder" });
    expect(env).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
    expect(rules.relay).toMatchObject({ name: "claude-opus-5-5", effort: "xhigh", credential: { variable: "ANTHROPIC_API_KEY", header: "x-api-key" } });
  });
});
