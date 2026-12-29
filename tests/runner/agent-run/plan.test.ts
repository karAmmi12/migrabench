// Contrôles d'agent-run avant de toucher à la pile (spec de l'étape 6, étapes
// 0 et 1 ; revue de conception de #234, validée par Karim le 04/12, points
// A2, A3, A4, B1 et B3). Les contournements validés par la revue sont des
// candidats de test : une branche où l'adaptateur aurait changé, un nom de run
// réutilisé, un run de trop, une autre version de l'outil.
import { describe, expect, it } from "vitest";
import { inN, kitProblems, nextRunName, prerequisiteProblems, repositoryProblems, runNameProblem, sleptBetween, toolVersionProblem } from "../../../runner/agent-run/plan.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import { configurationFile, KIT } from "../../score/agent-records.ts";

const SUBSCRIPTION = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", "results/campaigns/x.json");
const READY = { env: { CLAUDE_CODE_OAUTH_TOKEN: "token", MIGRABENCH_CAMPAIGN_ACCOUNT: "account@example.invalid" }, image: { present: true, dockerfileDigest: "sha256:aa" }, dockerfileDigest: "sha256:aa" };

describe("the prerequisites of the adapter, before the stack (step 0, witness of the issue)", () => {
  it("passes when the secret, the account and the image are there", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, READY)).toEqual([]);
  });

  it("names every missing prerequisite at once", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, { ...READY, env: {}, image: { present: false } })).toEqual([
      "CLAUDE_CODE_OAUTH_TOKEN is not set in this shell: run claude setup-token, then export it",
      "MIGRABENCH_CAMPAIGN_ACCOUNT is not set in this shell: the address of the campaign account, to be redacted",
      "Image migrabench-agent-claude-code is not built: npm run migrabench -- agent-run --build claude-code",
    ]);
  });

  it("refuses a credential that would give another access than the one declared (A4)", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, { ...READY, env: { ...READY.env, ANTHROPIC_API_KEY: "key" } })).toEqual(["ANTHROPIC_API_KEY is set in this shell: unset it, it would give another access than subscription"]);
  });

  it("takes several account addresses, separated by commas (campaign on two accounts)", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, { ...READY, env: { ...READY.env, MIGRABENCH_CAMPAIGN_ACCOUNT: "first@example.invalid,second@example.invalid" } })).toEqual([]);
  });

  it.each(["first@example.invalid second@example.invalid", "first@example.invalid;second@example.invalid", "first@example.invalid, second@example.invalid", "first@example.invalid,", "first"])("refuses a value that would redact nothing, never showing it (%s)", (value) => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, { ...READY, env: { ...READY.env, MIGRABENCH_CAMPAIGN_ACCOUNT: value } })).toEqual([
      "MIGRABENCH_CAMPAIGN_ACCOUNT is not a list of email addresses separated by commas, without spaces: the addresses of the campaign accounts could not be redacted",
    ]);
  });

  it("asks no campaign account in API key mode (witness of the issue: no change of code)", () => {
    const apiKey = { ...SUBSCRIPTION, access: { mode: "api-key" as const, offer: "API" } };
    expect(prerequisiteProblems(CLAUDE_CODE, apiKey, { ...READY, env: { ANTHROPIC_API_KEY: "key" } })).toEqual([]);
  });

  it("refuses an image built from another Dockerfile: the version of the tool would differ (A3)", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, SUBSCRIPTION, { ...READY, image: { present: true, dockerfileDigest: "sha256:bb" } })).toEqual([
      "Image migrabench-agent-claude-code was built from Dockerfile sha256:bb, where runner/agents/claude-code/Dockerfile is sha256:aa: npm run migrabench -- agent-run --build claude-code",
    ]);
  });

  it("refuses a configuration of another tool than the adapter", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, { ...SUBSCRIPTION, tool: "codex-cli" }, READY)).toEqual(["Configuration claude-code-without-framing declares tool codex-cli, where the adapter is claude-code"]);
  });

  it("refuses a custom model to an adapter that cannot declare one (G7 of #237)", () => {
    expect(prerequisiteProblems(CLAUDE_CODE, { ...SUBSCRIPTION, customModel: true }, READY)).toEqual(["Configuration claude-code-without-framing declares a custom model, which Claude Code cannot declare"]);
  });
});

describe("the repository and the kit (step 1)", () => {
  it("refuses a modified tree, in both modes", () => {
    expect(repositoryProblems({ counted: false, dirty: [" M runner/cli.ts"], head: "a", originMain: "b" })).toEqual(["The tree is modified, commit first:\n M runner/cli.ts"]);
  });

  it("refuses a counted run from a commit other than origin/main: a branch could change what the adapter passes (A2)", () => {
    expect(repositoryProblems({ counted: true, dirty: [], head: "a", originMain: "b" })).toEqual(["HEAD a is not origin/main b: a counted run starts from origin/main"]);
    expect(repositoryProblems({ counted: false, dirty: [], head: "a", originMain: "b" })).toEqual([]);
  });

  it("refuses a kit whose digest differs from the declaration (witness of the spec)", () => {
    expect(kitProblems(KIT, KIT)).toEqual([]);
    expect(kitProblems(KIT, { ...KIT, brief: "sha256:00" })).toEqual([`brief: the kit gives sha256:00, where the configuration declares ${KIT.brief}`]);
  });
});

describe("the name of a run (B1) and N (B3)", () => {
  it("is the next free number, counting main, the branches and the pull requests of the configuration", () => {
    expect(nextRunName([])).toBe("run-01");
    expect(nextRunName(["run-01", "run-03"])).toBe("run-04");
  });

  it("refuses any other name: a run is never launched again under a used name", () => {
    expect(runNameProblem("run-02", ["run-01"])).toBeUndefined();
    expect(runNameProblem("run-01", ["run-01"])).toBe("Run run-01 is not the next free name of the configuration: run-02");
    expect(runNameProblem("best", [])).toBe("Run best is not the next free name of the configuration: run-01");
  });

  it("counts in N the runs, the stops of the budget after the first, and every open launch whose outcome is not merged yet (#250)", () => {
    expect(inN({ runs: 2, stops: 2, open: 1 })).toBe(4);
    expect(inN({ runs: 0, stops: 1, open: 0 })).toBe(0);
  });
});

describe("the version of the tool (A3)", () => {
  it("refuses a version that differs from the runs already versioned of the configuration", () => {
    expect(toolVersionProblem("2.1.332 (Claude Code)", [])).toBeUndefined();
    expect(toolVersionProblem("2.1.332 (Claude Code)", ["2.1.332 (Claude Code)"])).toBeUndefined();
    expect(toolVersionProblem("2.1.336 (Claude Code)", ["2.1.332 (Claude Code)"])).toBe("The image gives version 2.1.336 (Claude Code), where the runs of the configuration used 2.1.332 (Claude Code)");
  });
});

// Lignes relevées le 04/12 dans `pmset -g log` sur le Mac de Karim (session
// du ticket #234), copiées telles quelles.
const PMSET = [
  "2026-12-03 21:56:49 +0100 DarkWake            \tDarkWake from Deep Idle [CDNP] : due to NUB.SPMI0Sw3IRQ nub-spmi0.0x02 rtc/SleepService Using BATT (Charge:35%) 2 secs    ",
  "2026-12-03 21:56:51 +0100 Sleep               \tEntering Sleep state due to 'Sleep Service Back to Sleep':TCPKeepAlive=active Using Batt (Charge:35%) 1075 secs ",
  "2026-12-03 22:14:46 +0100 DarkWake            \tDarkWake from Deep Idle [CDNP] : due to NUB.SPMI0Sw3IRQ nub-spmi0.0x02 rtc/SleepService Using BATT (Charge:35%) 2 secs    ",
].join("\n");

describe("a sleep of the machine (D4)", () => {
  it("is a Sleep line of pmset between the start and the end of the agent", () => {
    expect(sleptBetween(PMSET, new Date("2026-12-03T20:50:00Z"), new Date("2026-12-03T21:00:00Z"))).toBe(true);
    expect(sleptBetween(PMSET, new Date("2026-12-03T20:57:00Z"), new Date("2026-12-03T21:10:00Z"))).toBe(false);
  });

  it("never counts a DarkWake as a sleep", () => {
    expect(sleptBetween(PMSET.split("\n")[0] as string, new Date("2026-12-03T20:50:00Z"), new Date("2026-12-03T21:00:00Z"))).toBe(false);
  });
});
