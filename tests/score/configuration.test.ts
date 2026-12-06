// Configuration `configuration/2` : déclaration, relevés d'agent-run, runs
// substitués, interruptions et pannes du banc pendant un run (spec de
// l'étape 6, « Configuration `configuration/2` » et « `migrabench
// agent-run` » ; revue de conception de #233, validée par Karim le 04/12).
//
// Fixtures : les vraies mesures de la campagne 20261203-25755f0 présentées
// comme runs (score-variants.ts), le vrai journal du candidat d'essai, et des
// relevés d'agent-run construits (agent-records.ts, point I de la revue).
import { describe, expect, it } from "vitest";
import { cited, sha256 } from "../../shared/digest.ts";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { BEFORE_AGENT_BENCH_FAILURES, BENCH_FAILURE_REASONS, BUDGET_BENCH_FAILURES, checkConfiguration, checkSameKit, type ConfigurationFile, type ConfigurationTree, measuredPath, type StoppedRun } from "../../score/configuration.ts";
import { ScoreError } from "../../score/input.ts";
import { agentRunText, BENCH_DIAGNOSTIC, configurationFile, INTERRUPTED_JOURNAL, interruptionFolder, interruptionPath, KIT, substitutedJournal, TRIAL_JOURNAL, tree } from "./agent-records.ts";
import { RELAY_LOG, substitutedRelay, unservedRelay } from "./relay-fixtures.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const campaign = campaign25755f0();
const ID = "claude-code-without-framing";
const DIRECTORY = "candidates/claude-code-without-framing";
const run = (n: number) => `${DIRECTORY}/run-${n}`;
const id = (n: number) => `20261204T00000${n}Z-25755f0-candidates-claude-code-without-framing-run-${n}`;
const measured = (n: number): VersionedMeasure => {
  const input = asRun(campaign.references[n % 5] as Input, measuredPath(run(n)), id(n), MIGRATED);
  return { path: `results/counted/${input.measure.measureId}`, input };
};

function check(file: ConfigurationFile, configurationTree: ConfigurationTree, measures: VersionedMeasure[] = [measured(1), measured(2)]) {
  return checkConfiguration(file, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), ...measures], configurationTree);
}

const twoRuns = (overrides: Partial<ConfigurationFile> = {}) => configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)] }, overrides);

describe("the declaration of a configuration/2 (A1, B2)", () => {
  it("reads the runs, their stop at the ceiling, and the effort the gateway shows (E1, C2; #256)", () => {
    const configuration = check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(2)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(2), { stoppedAtCeiling: true }) } } }));
    expect(configuration.runs.map(({ candidate, agent }) => [candidate, agent?.stoppedAtCeiling, agent?.effortChecked])).toEqual([
      [run(1), false, true],
      [run(2), true, true],
    ]);
    expect(configuration.agent).toEqual({ substituted: [], relaunched: [], counted: [], benchFailures: [] });
  });

  it("measures the candidate in the candidate/ folder of a run, never the run folder that holds the provenance (#234)", () => {
    expect(measuredPath(run(1))).toBe(`${run(1)}/candidate`);
    const ofRunFolder = (n: number): VersionedMeasure => {
      const input = asRun(campaign.references[n % 5] as Input, run(n), id(n), MIGRATED);
      return { path: `results/counted/${input.measure.measureId}`, input };
    };
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)]), [ofRunFolder(1), measured(2)])).toThrow(`Run ${run(1)} has no counted measure in the campaign`);
  });

  it("reads a run stopped by the usage limit of its access, and refuses any other cause of stop (C3 of #234)", () => {
    const configuration = check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(2)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(2), { stoppedBy: "usage-limit" }) } } }));
    expect(configuration.runs.map(({ agent }) => agent?.stoppedBy)).toEqual([undefined, "usage-limit"]);
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(2)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(2), { stoppedBy: "human" }) } } }))).toThrow("stopped by human");
  });

  it("refuses the format configuration/1, and a configuration that names no campaign (A1)", () => {
    expect(() => check(twoRuns({ format: "configuration/1" as ConfigurationFile["format"] }), tree(ID, [run(1), run(2)]))).toThrow("where configuration/2 is expected");
    const { campaign: _, ...noCampaign } = twoRuns();
    expect(() => check(noCampaign as ConfigurationFile, tree(ID, [run(1), run(2)]))).toThrow("names no campaign");
  });

  it("refuses a declaration without model, effort, access or kit", () => {
    expect(() => check(twoRuns({ model: "" }), tree(ID, [run(1), run(2)]))).toThrow("declares no model");
    expect(() => check(twoRuns({ access: { mode: "free" as "local", offer: "x" } }), tree(ID, [run(1), run(2)]))).toThrow("access mode");
    expect(() => check(twoRuns({ kit: { ...KIT, brief: "brief" } }), tree(ID, [run(1), run(2)]))).toThrow("kit");
  });

  it("reads a custom model declared as true, and refuses any other value (G7 of #237)", () => {
    expect(check(twoRuns({ customModel: true }), tree(ID, [run(1), run(2)])).runs).toHaveLength(2);
    for (const value of [false, "true", 1]) {
      expect(() => check(twoRuns({ customModel: value as true }), tree(ID, [run(1), run(2)]))).toThrow("declares customModel");
    }
  });

  it("refuses a run without the record of agent-run, or whose kit, configuration or run differ (B2)", () => {
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { journal: TRIAL_JOURNAL } } }))).toThrow(`Run ${run(1)} has no record of agent-run`);
    const otherKit = agentRunText(ID, run(1), { kit: { ...KIT, prompt: cited(sha256("another prompt")) } });
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { journal: TRIAL_JOURNAL, agentRun: otherKit } } }))).toThrow(`${run(1)}/provenance/agent-run.json was launched with kit`);
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText("gemini", run(1)) } } }))).toThrow("is a record of configuration gemini");
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(2)) } } }))).toThrow("is a record of run run-2");
  });

  it("refuses the kits of two configurations of a campaign that differ (B1)", () => {
    const other = configurationFile("antigravity-cli-without-framing", "candidates/antigravity-cli-without-framing", CAMPAIGN_25755F0, {}, { tool: "antigravity-cli" });
    expect(() => checkSameKit([twoRuns(), other])).not.toThrow();
    expect(() => checkSameKit([twoRuns(), { ...other, kit: { ...KIT, copyDigest: cited(sha256("another copy")) } }])).toThrow(ScoreError);
  });
});

describe("a substituted model (C1, C4, C5)", () => {
  // #256 : la substitution se lit au journal de la passerelle.
  const withRun3 = (gateway: string, lists: Partial<ConfigurationFile> = {}) =>
    check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], substituted: [run(3)], ...lists }), tree(ID, [run(1), run(2), run(3)], { provenance: { [run(3)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(3), { gateway }), gateway } } }));

  it("lists apart, out of N, a run whose journal shows another model (witness of the issue)", () => {
    const configuration = withRun3(substitutedRelay());
    expect(configuration.runs.map(({ candidate }) => candidate)).toEqual([run(1), run(2)]);
    expect(configuration.agent?.substituted).toEqual([{ run: run(3), models: ["claude-haiku-5-5"] }]);
  });

  it("refuses a run counted in N whose journal shows another model", () => {
    expect(() => check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2), run(3)] }), tree(ID, [run(1), run(2), run(3)], { provenance: { [run(3)]: { journal: substitutedJournal(), agentRun: agentRunText(ID, run(3), { gateway: substitutedRelay() }), gateway: substitutedRelay() } } }), [measured(1), measured(2), measured(3)])).toThrow(
      `Run ${run(3)} is counted in N and its journal shows claude-haiku-5-5`,
    );
  });

  it("refuses a run listed as substituted whose journal shows only the declared models: it would leave N (C5)", () => {
    expect(() => withRun3(RELAY_LOG)).toThrow(`Run ${run(3)} is listed as substituted and its journal shows only the declared models`);
  });

  it("refuses a substituted run that has a counted measure", () => {
    expect(() =>
      check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], substituted: [run(3)] }), tree(ID, [run(1), run(2), run(3)], { provenance: { [run(3)]: { journal: substitutedJournal(), agentRun: agentRunText(ID, run(3), { gateway: substitutedRelay() }), gateway: substitutedRelay() } } }), [measured(1), measured(2), measured(3)]),
    ).toThrow(`Substituted run ${run(3)} has a counted measure`);
  });

  it("refuses a run whose journal is missing or whose log of the gateway is unreadable: the check examined nothing (C4)", () => {
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { agentRun: agentRunText(ID, run(1)) } } }))).toThrow(`Run ${run(1)} has no journal`);
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2)], { provenance: { [run(1)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(1), { gateway: "not json" }), gateway: "not json" } } }))).toThrow("is not readable");
  });

  it("refuses a run listed twice, and a folder left out of the lists", () => {
    expect(() => withRun3(substitutedRelay(), { runs: [run(1), run(2), run(3)] })).toThrow(`The configuration lists run ${run(3)} twice`);
    expect(() => check(twoRuns(), tree(ID, [run(1), run(2), run(3)]))).toThrow(`The configuration leaves out ${run(3)}`);
  });
});

describe("interrupted runs (D1, D2, C7)", () => {
  const listed = (...names: string[]) => names.map((name) => interruptionPath(ID, name));
  const withInterruptions = (folders: ConfigurationTree["interruptions"], names = folders.map(({ path }) => path.split("/").at(-1) as string)) =>
    check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: listed(...names) }), tree(ID, [run(1), run(2)], { interruptions: folders }));

  it("relaunches the first interruption of a configuration, and counts the second in N as interrupted (witness of the issue)", () => {
    // Listés dans le désordre : l'heure d'interruption décide.
    const configuration = withInterruptions([
      interruptionFolder(ID, { name: "run-4", stoppedAt: "2026-12-11T09:00:00Z", journal: TRIAL_JOURNAL.split("\n").slice(0, 20).join("\n") }),
      interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z" }),
    ]);
    expect(configuration.agent?.relaunched.map(({ record }) => record)).toEqual([interruptionPath(ID, "run-3")]);
    expect(configuration.agent?.counted.map(({ record, signal }) => [record, signal])).toEqual([[interruptionPath(ID, "run-4"), "SIGINT"]]);
  });

  it("counts every interruption after the first in N", () => {
    const configuration = withInterruptions(["run-3", "run-4", "run-5"].map((name, index) => interruptionFolder(ID, { name, stoppedAt: `2026-12-1${index}T09:00:00Z` })));
    expect(configuration.agent?.counted).toHaveLength(2);
  });

  it("lists as substituted an interruption whose partial journal shows another model, without using the relaunch (C7)", () => {
    const configuration = withInterruptions([
      interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", journal: TRIAL_JOURNAL, gateway: substitutedRelay() }),
      interruptionFolder(ID, { name: "run-4", stoppedAt: "2026-12-11T09:00:00Z" }),
    ]);
    expect(configuration.agent?.substituted).toEqual([{ run: interruptionPath(ID, "run-3"), models: ["claude-haiku-5-5"] }]);
    expect(configuration.agent?.relaunched.map(({ record }) => record)).toEqual([interruptionPath(ID, "run-4")]);
    expect(configuration.agent?.counted).toEqual([]);
  });

  it("refuses a record left out of the configuration, and a listed record that does not exist", () => {
    const folders = [interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z" }), interruptionFolder(ID, { name: "run-4", stoppedAt: "2026-12-11T09:00:00Z" })];
    expect(() => withInterruptions(folders, ["run-3"])).toThrow(`The configuration leaves out ${interruptionPath(ID, "run-4")}`);
    expect(() => withInterruptions(folders, ["run-3", "run-4", "run-5"])).toThrow(`Record ${interruptionPath(ID, "run-5")} is not a folder of`);
  });

  it("refuses a record of another configuration, of another kit, or an interruption without a signal", () => {
    expect(() => withInterruptions([interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", overrides: { configuration: "gemini" } })])).toThrow("is a record of configuration gemini");
    expect(() => withInterruptions([interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", overrides: { kit: { ...KIT, prompt: cited(sha256("x")) } } })])).toThrow("was launched with kit");
    expect(() => withInterruptions([interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", overrides: { signal: "" } })])).toThrow("gives no signal");
  });

  it("refuses a time that is not an ISO time in UTC: the order of the interruptions would be wrong", () => {
    expect(() => withInterruptions([interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T10:00:00+01:00" })])).toThrow("UTC");
  });

  it("refuses a partial journal whose digest differs from the record", () => {
    const folder = interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", journal: TRIAL_JOURNAL });
    expect(() => withInterruptions([{ ...folder, files: { ...folder.files, "session.jsonl": substitutedJournal() } }])).toThrow("digest");
  });
});

describe("one relaunch budget for the stops during the agent (#250, decision of Karim on 04/12)", () => {
  const SESSION_NEVER_OPENED = "Not logged in · Please run /login\n";
  const stops = (folders: ConfigurationTree["interruptions"]) =>
    check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: folders.map(({ path }) => path) }), tree(ID, [run(1), run(2)], { interruptions: folders }));
  const interruption = (name: string, stoppedAt: string) => interruptionFolder(ID, { name, stoppedAt, journal: INTERRUPTED_JOURNAL });
  const bench = (name: string, stoppedAt: string, reason: string, journal: string | null = INTERRUPTED_JOURNAL, gateway?: string) => interruptionFolder(ID, { name, stoppedAt, cause: "bench", ...(journal === null ? {} : { journal }), ...(gateway === undefined ? {} : { gateway }), bench: { reason, diagnostic: BENCH_DIAGNOSTIC } });
  const causes = (list: readonly StoppedRun[] | undefined) => (list ?? []).map(({ record, cause, signal, reason }) => [record.split("/").at(-1), cause, signal ?? reason]);

  it("counts in N a bench failure after an interruption, with its cause (witness of the spec)", () => {
    const configuration = stops([interruption("run-3", "2026-12-10T09:00:00Z"), bench("run-4", "2026-12-11T09:00:00Z", "bench-lock-lost")]);
    expect(causes(configuration.agent?.relaunched)).toEqual([["run-3", "interrupted", "SIGINT"]]);
    expect(causes(configuration.agent?.counted)).toEqual([["run-4", "bench", "bench-lock-lost"]]);
  });

  it("counts in N an interruption after a bench failure: the first stop of either cause uses the relaunch", () => {
    const configuration = stops([interruption("run-4", "2026-12-11T09:00:00Z"), bench("run-3", "2026-12-10T09:00:00Z", "docker-unresponsive")]);
    expect(causes(configuration.agent?.relaunched)).toEqual([["run-3", "bench", "docker-unresponsive"]]);
    expect(causes(configuration.agent?.counted)).toEqual([["run-4", "interrupted", "SIGINT"]]);
  });

  it("puts access-mismatch in the budget: the agent ran and its output could be read (B1)", () => {
    const configuration = stops([bench("run-3", "2026-12-10T09:00:00Z", "access-mismatch"), bench("run-4", "2026-12-11T09:00:00Z", "access-mismatch")]);
    expect(causes(configuration.agent?.counted)).toEqual([["run-4", "bench", "access-mismatch"]]);
  });

  it("leaves out of the budget the failures before the agent: a session never opened, the usage limit before any answer", () => {
    const configuration = stops([
      interruption("run-3", "2026-12-10T09:00:00Z"),
      bench("run-4", "2026-12-11T09:00:00Z", "session-not-started", SESSION_NEVER_OPENED),
      bench("run-5", "2026-12-12T09:00:00Z", "usage-limit-before-start", null, unservedRelay(429)),
    ]);
    expect(causes(configuration.agent?.relaunched)).toEqual([["run-3", "interrupted", "SIGINT"]]);
    expect(configuration.agent?.counted).toEqual([]);
    expect(configuration.agent?.benchFailures.map(({ reason }) => reason)).toEqual(["session-not-started", "usage-limit-before-start"]);
  });

  it("refuses a failure labelled before the agent whose journal shows a session or an answer of the model (B2)", () => {
    // Le vrai journal partiel du run de contrôle 20261204T140211Z : une
    // session ouverte et des réponses du modèle.
    expect(() => stops([bench("run-3", "2026-12-10T09:00:00Z", "session-not-started")])).toThrow("is labelled session-not-started and its journal shows a session");
    expect(() => stops([bench("run-3", "2026-12-10T09:00:00Z", "usage-limit-before-start", INTERRUPTED_JOURNAL, RELAY_LOG)])).toThrow("is labelled usage-limit-before-start and its journal shows an answer of the model");
  });

  it("splits the reasons in two closed lists, shared with agent-run", () => {
    expect([...BUDGET_BENCH_FAILURES, ...BEFORE_AGENT_BENCH_FAILURES].toSorted()).toEqual([...BENCH_FAILURE_REASONS].toSorted());
    expect(BEFORE_AGENT_BENCH_FAILURES).toEqual(["session-not-started", "usage-limit-before-start", "model-server-unavailable"]);
  });
});

describe("a bench failure during a run (C8 corrected)", () => {
  const DIAGNOSTIC = "docker version: Cannot connect to the Docker daemon at unix:///var/run/docker.sock\n";
  const withBench = (bench: { reason: string; diagnostic?: string }, edit: (folder: ConfigurationTree["interruptions"][number]) => ConfigurationTree["interruptions"][number] = (folder) => folder) =>
    check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: [interruptionPath(ID, "run-3")] }), tree(ID, [run(1), run(2)], { interruptions: [edit(interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", cause: "bench", bench }))] }));

  it("lists a bench failure detected by agent-run, with its diagnostic; the first stop of the budget is relaunched, out of N (#250)", () => {
    const configuration = withBench({ reason: "docker-unresponsive", diagnostic: DIAGNOSTIC });
    // Durée du lancement jusqu'à l'arrêt, mesurée par le banc (#236, D4).
    const stopped = { record: interruptionPath(ID, "run-3"), stoppedAt: "2026-12-10T09:00:00Z", cause: "bench", reason: "docker-unresponsive", durationMs: 7_200_000 };
    expect(configuration.agent?.benchFailures).toEqual([{ ...stopped, diagnostic: DIAGNOSTIC }]);
    expect(configuration.agent?.counted).toEqual([]);
    expect(configuration.agent?.relaunched).toEqual([stopped]);
  });

  it("refuses a bench failure without diagnostic, or with an empty one", () => {
    expect(() => withBench({ reason: "docker-unresponsive" })).toThrow("has no diagnostic");
    expect(() => withBench({ reason: "docker-unresponsive", diagnostic: "" })).toThrow("has no diagnostic");
    expect(() => withBench({ reason: "docker-unresponsive", diagnostic: DIAGNOSTIC }, (folder) => ({ ...folder, files: { ...folder.files, "diagnostic.txt": "edited" } }))).toThrow("digest");
  });

  it("checks the record before reading a substitution in its journal: a forged bench record does not pass (review of #233)", () => {
    expect(() =>
      check(configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: [interruptionPath(ID, "run-3")] }), tree(ID, [run(1), run(2)], { interruptions: [interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", cause: "bench", bench: { reason: "agent-was-bad" }, journal: substitutedJournal() })] })),
    ).toThrow("reason agent-was-bad is not a bench failure");
  });

  it("accepts the reasons that agent-run detects before the session or on the access (C2 and C3 of #234)", () => {
    expect(BENCH_FAILURE_REASONS).toEqual(["docker-unresponsive", "bench-lock-lost", "session-not-started", "access-mismatch", "usage-limit-before-start", "model-server-unavailable", "model-server-lost", "gateway-lost"]);
    // Les motifs du serveur de modèle sont ceux d'un accès local
    // (codex-configuration.test.ts) ; ceux d'avant la première réponse
    // exigent le journal de la passerelle (relay-configuration.test.ts).
    for (const reason of BENCH_FAILURE_REASONS.filter((reason) => !reason.startsWith("model-server-") && reason !== "usage-limit-before-start")) expect(withBench({ reason, diagnostic: DIAGNOSTIC }).agent?.benchFailures.map((failure) => failure.reason)).toEqual([reason]);
  });

  it("reads the real bench record and the real partial journal of the control runs of #234", () => {
    const configuration = check(
      configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: [interruptionPath(ID, "run-3"), interruptionPath(ID, "run-4")] }),
      tree(ID, [run(1), run(2)], {
        interruptions: [
          interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z", journal: INTERRUPTED_JOURNAL }),
          interruptionFolder(ID, { name: "run-4", stoppedAt: "2026-12-10T10:00:00Z", cause: "bench", journal: INTERRUPTED_JOURNAL, bench: { reason: "bench-lock-lost", diagnostic: BENCH_DIAGNOSTIC } }),
        ],
      }),
    );
    expect(configuration.agent?.relaunched.map(({ record, signal }) => [record, signal])).toEqual([[interruptionPath(ID, "run-3"), "SIGINT"]]);
    expect(configuration.agent?.benchFailures.map(({ reason, diagnostic }) => [reason, diagnostic])).toEqual([["bench-lock-lost", BENCH_DIAGNOSTIC]]);
  });

  it("refuses a reason outside the closed list: a label typed by hand", () => {
    expect(() => withBench({ reason: "agent-was-bad", diagnostic: DIAGNOSTIC })).toThrow("reason agent-was-bad is not a bench failure that agent-run detects");
  });
});
