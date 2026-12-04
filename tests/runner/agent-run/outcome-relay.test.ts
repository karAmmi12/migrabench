// Ce que vaut un lancement d'un agent au relais (#256 ; revue de conception
// validée par Karim le 04/12 : A5, B3 à B6) : la passerelle fait foi pour la
// réponse du modèle et son nom, le journal de l'outil n'est qu'un témoin.
//
// Journaux : le vrai journal du candidat d'essai (#126) et celui de la sonde
// du relais (tests/score/relay-fixtures.ts), et des variantes décrites.
import { describe, expect, it } from "vitest";
import { classify, type LaunchFacts } from "../../../runner/agent-run/outcome.ts";
import { ANTIGRAVITY_CLI } from "../../../runner/agents/antigravity-cli.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import { CODEX } from "../../../runner/agents/codex.ts";
import { configurationFile, substitutedJournal, TRIAL_JOURNAL } from "../../score/agent-records.ts";
import { geminiRelay, RELAY_LOG, relayWith, substitutedRelay, unservedRelay } from "../../score/relay-fixtures.ts";

const CLAUDE = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", "results/campaigns/x.json");
const facts = (overrides: Partial<LaunchFacts> = {}): LaunchFacts => ({ journal: TRIAL_JOURNAL, gateway: RELAY_LOG, exitCode: 0, stoppedAtCeiling: false, slept: false, ...overrides });
const outcome = (overrides: Partial<LaunchFacts> = {}) => classify(CLAUDE_CODE, CLAUDE, facts(overrides));

describe("a launch behind the relay", () => {
  it("is a run on the real logs", () => {
    expect(outcome()).toEqual({ kind: "run" });
  });

  it("is a substitution when the provider says another model answered (B3)", () => {
    expect(outcome({ gateway: substitutedRelay() })).toEqual({ kind: "substituted", models: ["claude-haiku-5-5"] });
  });

  it("is not one when only the journal of the tool names another model, which the agent can write (B4)", () => {
    expect(outcome({ journal: substitutedJournal() })).toEqual({ kind: "run" });
  });

  it("takes the access as the gateway gives it, whatever the journal of the tool shows (A5)", () => {
    expect(outcome({ journal: TRIAL_JOURNAL.replace('"apiKeySource":"none"', '"apiKeySource":"ANTHROPIC_API_KEY"') })).toEqual({ kind: "run" });
  });

  it("is a bench failure before the agent when nothing was served: a quota on a 429, the model server otherwise (B5, B6)", () => {
    expect(outcome({ gateway: unservedRelay(429) })).toMatchObject({ kind: "bench", reason: "usage-limit-before-start" });
    expect(outcome({ gateway: unservedRelay(401) })).toMatchObject({ kind: "bench", reason: "model-server-unavailable" });
    expect(outcome({ gateway: relayWith((request) => ({ ...request, allowed: false, status: 403, completed: false })) })).toMatchObject({ kind: "bench", reason: "model-server-unavailable" });
  });

  it("does not believe an answer that only the journal of the tool shows (B5)", () => {
    expect(outcome({ gateway: unservedRelay(500) })).toMatchObject({ kind: "bench", reason: "model-server-unavailable" });
  });

  it("is a lost gateway without its log", () => {
    const { gateway: _, ...without } = facts();
    expect(classify(CLAUDE_CODE, CLAUDE, without)).toMatchObject({ kind: "bench", reason: "gateway-lost" });
  });

  it("is a run of Antigravity read at the gateway under the name of the API (B1)", () => {
    const configuration = { ...CLAUDE, tool: "antigravity-cli", model: "gemini-4-hydrogen-high", apiModel: "gemini-4-hydrogen", access: { mode: "api-key" as const, offer: "AI Studio" } };
    const journal = '{"event":"init","init":{"model":"gemini-4-hydrogen-high"}}\n';

    expect(classify(ANTIGRAVITY_CLI, configuration, facts({ journal, gateway: geminiRelay() }))).toEqual({ kind: "run" });
  });
});

describe("the review of #256", () => {
  it("calls an unreadable log of the gateway a lost gateway, for Codex in API key mode too", () => {
    const configuration = { ...CLAUDE, tool: "codex-cli", access: { mode: "api-key" as const, offer: "x" } };

    expect(classify(CODEX, configuration, facts({ journal: '{"type":"thread.started"}\n', gateway: "{" }))).toMatchObject({ kind: "bench", reason: "gateway-lost" });
  });

  it.each([CLAUDE_CODE, CODEX])("holds the declared name of the API for $name", (adapter) => {
    const configuration = { ...CLAUDE, tool: adapter.tool, model: "alias", apiModel: "exact-name", access: { mode: "api-key" as const, offer: "x" } };

    expect(adapter.network!(configuration, "x").rules.relay).toMatchObject({ name: "exact-name" });
    expect(adapter.command("p", configuration)).toContain("alias");
  });
});
