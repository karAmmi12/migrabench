// Ce que vaut un lancement d'agent-run (revue de conception de #234,
// validée par Karim le 04/12, points C1 à C4, D1 à D5) : un run, un run
// substitué, une interruption ou une panne du banc.
//
// Journal : le vrai journal du candidat d'essai (#126) et des variantes
// dérivées de lui, décrites à leur construction.
import { describe, expect, it } from "vitest";
import { classify, type LaunchFacts } from "../../../runner/agent-run/outcome.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import { CONTROL_JOURNAL, configurationFile, substitutedJournal, TRIAL_JOURNAL } from "../../score/agent-records.ts";

const CONFIGURATION = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", "results/campaigns/x.json");
const facts = (overrides: Partial<LaunchFacts> = {}): LaunchFacts => ({ journal: TRIAL_JOURNAL, exitCode: 0, stoppedAtCeiling: false, slept: false, ...overrides });
const outcome = (overrides: Partial<LaunchFacts> = {}, configuration = CONFIGURATION) => classify(CLAUDE_CODE, configuration, facts(overrides));

// Variante du vrai journal : une ligne modifiée par l'appelant.
function derived(edit: (line: Record<string, unknown>) => Record<string, unknown> | undefined): string {
  return TRIAL_JOURNAL.split("\n")
    .filter((text) => text.trim() !== "")
    .flatMap((text) => {
      const line = edit(JSON.parse(text) as Record<string, unknown>);
      return line === undefined ? [] : [JSON.stringify(line)];
    })
    .join("\n");
}
// FIXTURE CONSTRUITE d'après la documentation (voir claude-code.test.ts).
const usageLimited = (line: Record<string, unknown>) => (line["type"] === "result" ? { ...line, is_error: true, result: "You've hit your weekly limit" } : line);

describe("a launch that ran to its end", () => {
  it("is a run of N, with the real journal", () => {
    expect(outcome()).toEqual({ kind: "run" });
  });

  it("is a run of N with the journal of the control run of #234: no annex model, the declared model only", () => {
    expect(outcome({ journal: CONTROL_JOURNAL })).toEqual({ kind: "run" });
  });

  it("counts a failed agent in N: exit code, error, its own process killed, its memory limit (C1)", () => {
    expect(outcome({ exitCode: 1 })).toEqual({ kind: "run" });
    expect(outcome({ exitCode: 137, oomKilled: true })).toEqual({ kind: "run" });
  });

  it("counts a run stopped at the ceiling in N", () => {
    expect(outcome({ stoppedAtCeiling: true, exitCode: 143 })).toEqual({ kind: "run" });
  });

  it("lists as substituted a journal that shows another model (C4, witness of the spec)", () => {
    expect(outcome({ journal: substitutedJournal() })).toEqual({ kind: "substituted", models: ["claude-haiku-5-5"] });
  });

  it("counts in N a run stopped by the usage limit after the first answer of the model (C3)", () => {
    expect(outcome({ journal: derived(usageLimited) })).toEqual({ kind: "run", stoppedBy: "usage-limit" });
  });
});

describe("a bench failure, never a run (C2, C3, D5)", () => {
  it("is a session that never opened: no init line", () => {
    expect(outcome({ journal: "Not logged in · Please run /login\n", exitCode: 1 })).toEqual({ kind: "bench", reason: "session-not-started", detail: "The journal has no session line of Claude Code" });
  });

  it("is an access other than the one declared, or an unknown one (A4)", () => {
    const apiKey = derived((line) => (line["subtype"] === "init" ? { ...line, apiKeySource: "ANTHROPIC_API_KEY" } : line));
    expect(outcome({ journal: apiKey })).toEqual({ kind: "bench", reason: "access-mismatch", detail: "The journal shows access ANTHROPIC_API_KEY, where subscription is declared" });
    expect(outcome({ journal: apiKey }, { ...CONFIGURATION, access: { mode: "api-key", offer: "API" } })).toEqual({ kind: "run" });
  });

  it("is the usage limit reached before any answer of the model", () => {
    const before = derived((line) => (line["type"] === "assistant" || line["type"] === "user" ? undefined : usageLimited(line)));
    expect(outcome({ journal: before })).toMatchObject({ kind: "bench", reason: "usage-limit-before-start" });
  });

  it("is a failure detected by agent-run itself, before anything read in the journal", () => {
    expect(outcome({ benchFailure: { reason: "bench-lock-lost", detail: "lock taken by measure" }, journal: substitutedJournal() })).toEqual({ kind: "bench", reason: "bench-lock-lost", detail: "lock taken by measure" });
  });
});

describe("an interruption (D1 to D4)", () => {
  it("is a signal received while the agent ran", () => {
    expect(outcome({ interruption: "SIGHUP", exitCode: 143 })).toEqual({ kind: "interrupted", signal: "SIGHUP" });
  });

  it("is a sleep of the machine while the agent ran, in the same budget of one relaunch (D4)", () => {
    expect(outcome({ slept: true })).toEqual({ kind: "interrupted", signal: "sleep" });
  });

  it("leaves to the score a partial journal that shows another model (C7 of #233)", () => {
    expect(outcome({ interruption: "SIGINT", journal: substitutedJournal() })).toEqual({ kind: "interrupted", signal: "SIGINT" });
  });
});
