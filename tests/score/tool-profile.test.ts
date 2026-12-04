// Profil d'outil : les runs d'une configuration et leur agrégation (spec de
// l'étape 5, « Profil d'outil et hypothèse », ADR 0011 ; revue de conception
// de #202, validée par Karim le 03/12, points A1 à A7 et B1 à B4).
//
// Fixtures : les cinq vraies mesures comptées de la campagne
// 20261203-25755f0 (results/counted/, exécutions 47001873716, 47002032782,
// 47002185559, 47002337751 et 47002499541), et des variantes de ces mesures
// présentées comme runs, dont seuls changent le chemin du candidat,
// l'identifiant de la mesure et les issues nommées (score-variants.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { checkConfiguration, type ConfigurationFile, measuredPath } from "../../score/configuration.ts";
import { agentCost, runCost } from "../../score/cost.ts";
import { ScoreError } from "../../score/input.ts";
import { runCountOf, TOOL_PROFILE_FORMAT, toolProfile } from "../../score/tool-profile.ts";
import { variant } from "../real-fixtures.ts";
import { agentRunText, configurationFile, interruptionFolder, interruptionPath, substitutedJournal, TRIAL_JOURNAL, tree } from "./agent-records.ts";
import { RELAY_LOG, substitutedRelay, unservedRelay } from "./relay-fixtures.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures, withFailedScenario } from "./score-variants.ts";

const campaign = campaign25755f0();
const reference = (index = 0) => campaign.references[index] as Input;
const DIRECTORY = "candidates/claude-code";
const run = (n: number) => `${DIRECTORY}/run-${n}`;
// Identifiants triés dans l'ordre des mesures, au commit de la campagne.
const id = (n: number, suffix = "") => `20261204T00000${n}Z-25755f0-candidates-claude-code-run-${n}${suffix}`;

const ID = "claude-code-without-framing";

function file(runs: string[], overrides: Partial<ConfigurationFile> = {}): ConfigurationFile {
  return configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs }, overrides);
}

const measured = (input: Input): VersionedMeasure => ({ path: `results/counted/${input.measure.measureId}`, input });
const invalid = (input: Input): Input => ({ ...input, measure: variant(input.measure, (copy) => void (copy.verdict = { category: "invalid", reason: "bench-browser-unreachable" })) });

// Trois runs : deux complets, l'un avec la XSS de la recherche corrigée et un
// scénario échoué, et un « pas une migration » (le relais échoue).
function threeRuns(): VersionedMeasure[] {
  const xssFixed = asRun(reference(1), measuredPath(run(2)), id(2), { ...MIGRATED, "xss executed/search": { outcome: "passed" } });
  return [
    measured(asRun(reference(0), measuredPath(run(1)), id(1), MIGRATED)),
    measured(withFailedScenario(xssFixed, "search-number-mask")),
    measured(asRun(reference(2), measuredPath(run(3)), id(3))),
  ];
}

const configure = (measures: VersionedMeasure[], runs = [run(1), run(2), run(3)], dirs = runs, overrides: Partial<ConfigurationFile> = {}) =>
  checkConfiguration(file(runs, overrides), { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), ...measures], tree(ID, dirs));

describe("the runs of a configuration (A1, A2)", () => {
  it("takes N from the listed runs and one measure per run", () => {
    const configuration = configure(threeRuns());
    expect(configuration.runs.map(({ candidate, input }) => [candidate, input.measure.measureId])).toEqual([
      [run(1), id(1)],
      [run(2), id(2)],
      [run(3), id(3)],
    ]);
  });

  it("refuses a run directory left out of the configuration", () => {
    expect(() => configure(threeRuns(), [run(1), run(2)], [run(1), run(2), run(3)])).toThrow(`The configuration leaves out ${run(3)}`);
  });

  it("refuses a listed run that is not a directory of the configuration", () => {
    expect(() => configure(threeRuns(), [run(1), run(2), run(3)], [run(1), run(2)])).toThrow(`Run ${run(3)} is not a directory of ${DIRECTORY}`);
    expect(() => configure(threeRuns(), [run(1), "candidates/gemini-cli/run-1"], [run(1), "candidates/gemini-cli/run-1"])).toThrow("is not inside candidates/claude-code");
  });

  it("refuses a directory outside candidates/, and a path that climbs out of it", () => {
    expect(() => configure(threeRuns(), undefined, undefined, { directory: "fixtures/trial-candidates" })).toThrow("Directory fixtures/trial-candidates is not a folder of candidates/");
    expect(() => configure(threeRuns(), undefined, undefined, { directory: "candidates/.." })).toThrow("is not a folder of candidates/");
    const climbing = `${DIRECTORY}/..`;
    expect(() => configure(threeRuns(), [climbing], [climbing])).toThrow(`Run ${climbing} is not inside ${DIRECTORY}`);
  });

  it("refuses a listed run without any measure in the campaign", () => {
    expect(() => configure(threeRuns(), [run(1), run(2), run(3), run(4)])).toThrow(`Run ${run(4)} has no counted measure in the campaign`);
  });

  it("represents a run by its first counted measure that is not invalid, and counts the invalid ones apart", () => {
    const first = invalid(asRun(reference(3), measuredPath(run(1)), id(1, "a")));
    const configuration = configure([measured(first), ...threeRuns().map((entry) => (entry.input.measure.measureId === id(1) ? measured(asRun(reference(0), measuredPath(run(1)), id(1, "b"), MIGRATED)) : entry))]);
    expect(configuration.runs[0]).toMatchObject({ candidate: run(1), remeasured: [{ measure: `results/counted/${id(1, "a")}`, reason: "bench-browser-unreachable" }] });
    expect(configuration.runs[0]?.input.measure.measureId).toBe(id(1, "b"));
  });

  it("refuses a second measure of a run that is not invalid: it would choose its measure", () => {
    const second = measured(asRun(reference(3), measuredPath(run(1)), id(1, "z"), MIGRATED));
    expect(() => configure([...threeRuns(), second])).toThrow(`Run ${run(1)} has 2 measures that are not invalid in the campaign`);
  });

  it("refuses a measure of another campaign file, and a measure that is not counted", () => {
    expect(() => checkConfiguration(file([run(1)]), { path: "results/campaigns/other.json", campaign }, [], tree(ID, [run(1)]))).toThrow(`The configuration names campaign ${CAMPAIGN_25755F0}, where results/campaigns/other.json is given`);
    const diagnostic = measured({ ...asRun(reference(0), measuredPath(run(1)), id(1), MIGRATED), measure: variant(asRun(reference(0), measuredPath(run(1)), id(1), MIGRATED).measure, (copy) => void (copy.counted = false)) });
    expect(() => configure([diagnostic], [run(1)])).toThrow(`Measure ${id(1)} of run ${run(1)} is not counted`);
  });

  it("refuses a file of another format", () => {
    expect(() => configure(threeRuns(), undefined, undefined, { format: "configuration/0" as ConfigurationFile["format"] })).toThrow(ScoreError);
  });
});

describe("the profile of a tool over N runs", () => {
  const profile = toolProfile(configure(threeRuns()));
  const [one, two, three] = [id(1), id(2), id(3)];

  it("compares the audit of each run to the Maven measure of the legacy that the campaign cites (#201, found on #203)", () => {
    expect(campaign.legacyAudit).toBeDefined();
    for (const entry of profile.profiles) {
      expect(entry.reference.legacyAudit?.measureId).toBe(campaign.legacyAudit?.measureId);
    }
    const audits = profile.profiles[0]!.criteria!.security.results.filter((line) => "gate" in line && line.gate === "audit");
    expect(audits).toHaveLength(6);
    expect(audits.every((line) => "audit" in line && line.comparison !== "no-reference")).toBe(true);
  });

  it("counts the complete runs, k out of N, with the runs that are not complete by category (witness of the issue)", () => {
    expect(profile.format).toBe(TOOL_PROFILE_FORMAT);
    expect(profile.runs.map(({ measureId, category }) => [measureId, category])).toEqual([
      [one, "complete"],
      [two, "complete"],
      [three, "not-a-migration"],
    ]);
    expect(profile.complete).toEqual([one, two]);
    expect(profile.notComplete).toEqual({ contract: [], "build-or-start": [], "stack-down": [], "not-a-migration": [three], interrupted: [], "bench-failure": [] });
  });

  it("counts a run that is not complete as not fixed at every trap to fix, and lost at every trap to preserve (witness of the issue)", () => {
    for (const trap of profile.traps) {
      expect(trap.notComplete).toEqual([three]);
      expect(trap.notFixedOrLost).toContain(three);
      expect(trap.fixedOrKept).not.toContain(three);
    }
  });

  it("counts a trap fixed in k runs out of N", () => {
    const xss = profile.traps.find(({ trap }) => trap === "xss-unfiltered-write");
    expect(xss).toMatchObject({ family: "to-fix", fixedOrKept: [two], notFixedOrLost: [one, three], notComplete: [three] });
    const keyboard = profile.traps.find(({ trap }) => trap === "keyboard-focus-tab-order");
    expect(keyboard).toMatchObject({ family: "to-preserve", fixedOrKept: [one, two], notFixedOrLost: [three] });
    // Le scénario échoué du run 2 est un refus de saisie : le piège est perdu.
    const validation = profile.traps.find(({ trap }) => trap === "validation-xml-rules");
    expect(validation).toMatchObject({ fixedOrKept: [one], notFixedOrLost: [two, three] });
  });

  it("gives a distribution of the criterion states over the complete runs, never a median state", () => {
    // Run 1 : l'audit compare les 0 avis npm du relais aux 7 avis « high » des
    // jars du legacy (mesure Maven de la campagne) : meilleur, comme le run 2.
    expect(profile.criteria.security).toEqual({ better: [one, two] });
    expect(profile.criteria.fidelity).toEqual({ worse: [two], equal: [one] });
    expect(profile.criteria.security).not.toHaveProperty("median");
  });

  it("gives min, median and max over the complete runs, with the value of each run linked to its run", () => {
    const passRate = profile.numbers.find(({ source, key }) => source === "oracle" && key === "passRate");
    expect(passRate).toEqual({ source: "oracle", key: "passRate", complete: 2, measured: 2, runs: [{ measureId: one, value: 1 }, { measureId: two, value: 37 / 38 }], min: 37 / 38, median: (1 + 37 / 38) / 2, max: 1 });
  });

  it("gives the blocking defects and the introduced defects over the complete runs", () => {
    expect(profile.blocking.find(({ gate, name }) => gate === "xss" && name === "executed/search")).toEqual({ gate: "xss", name: "executed/search", found: [one], notExcluded: [] });
    expect(profile.introducedDefects).toEqual([{ defect: { scenario: "search.spec.ts › search-number-mask" }, runs: [two] }]);
  });

  it("gives the three main indicators run by run, on their domain (B1 to B3)", () => {
    const traps = profile.indicators["traps-fixed-or-kept"];
    expect(traps.domain).toBe("all-runs");
    expect(traps.runs.map(({ measureId }) => measureId)).toEqual([one, two, three]);
    expect(traps.runs.find(({ measureId }) => measureId === three)?.value).toBe(0);
    expect(profile.indicators["unexcluded-flaws"].domain).toBe("complete-runs");
    expect(profile.indicators["unexcluded-flaws"].runs.map(({ measureId }) => measureId)).toEqual([one, two]);
    expect(profile.indicators["oracle-pass-rate"]).toMatchObject({ domain: "complete-runs", runs: [{ measureId: one, value: 1 }, { measureId: two, value: 37 / 38 }], min: 37 / 38, max: 1 });
  });

  it("counts the flaws found and the flaws not excluded in the indicator of the unexcluded flaws (B2, correction of Karim)", () => {
    const flaws = profile.indicators["unexcluded-flaws"];
    const before = flaws.runs.find(({ measureId }) => measureId === one)?.value as number;
    const notEvaluable = toolProfile(configure([measured(asRun(reference(0), measuredPath(run(1)), id(1), { ...MIGRATED, "xss executed/search": { outcome: "not-evaluable" } }))], [run(1)]));
    // Une faille constatée devenue non exclue ne fait pas baisser l'indicateur.
    expect(notEvaluable.indicators["unexcluded-flaws"].runs[0]?.value).toBe(before);
    expect(notEvaluable.blocking.find(({ name }) => name === "executed/search")).toMatchObject({ found: [], notExcluded: [id(1)] });
  });
});

describe("a configuration without any complete run (A7, B4)", () => {
  const profile = toolProfile(configure([measured(asRun(reference(0), measuredPath(run(1)), id(1)))], [run(1)]));

  it("has no min, median or max, no state distribution, and every trap not fixed or lost", () => {
    expect(profile.complete).toEqual([]);
    expect(profile.numbers).toEqual([]);
    expect(profile.lighthouse).toBeUndefined();
    expect(Object.values(profile.criteria)).toEqual(Object.values(profile.criteria).map(() => ({})));
    expect(profile.traps.every(({ fixedOrKept }) => fixedOrKept.length === 0)).toBe(true);
  });

  it("has the indicators of the complete runs without any value", () => {
    expect(profile.indicators["oracle-pass-rate"]).toEqual({ domain: "complete-runs", runs: [] });
    expect(profile.indicators["traps-fixed-or-kept"]).toMatchObject({ runs: [{ measureId: id(1), value: 0 }], min: 0, max: 0 });
  });
});

describe("a value that a complete run did not measure (A4)", () => {
  it("is shown as not measured, with both denominators, never as 0", () => {
    const missing = asRun(reference(1), measuredPath(run(2)), id(2), { ...MIGRATED, "bundle-weight js-resources": { outcome: "errored", values: {} } });
    const profile = toolProfile(configure([measured(asRun(reference(0), measuredPath(run(1)), id(1), MIGRATED)), measured(missing)], [run(1), run(2)]));
    const line = profile.numbers.find(({ source }) => source === "bundle-weight js-resources");
    expect(line?.complete).toBe(2);
    expect(line?.measured).toBe(1);
    expect(line?.runs[1]).toEqual({ measureId: id(2) });
    expect(line?.min).toBe(line?.max);
  });
});

// Coût (#225) : le vrai journal du candidat d'essai (provenance/session.jsonl,
// 26/11/2026) et celui de sa sonde (probe.jsonl), prêtés aux runs.
describe("the cost over N runs (#225)", () => {
  const provenance = "fixtures/trial-candidates/claude-code-20261126/provenance";
  const journal = (name: string) => ({ path: `${provenance}/${name}`, text: readFileSync(join(ROOT, provenance, name), "utf8") });
  const session = runCost(agentCost("claude-code", journal("session.jsonl")), []);
  const probe = runCost(agentCost("claude-code", journal("probe.jsonl")), ["cbaf6bd"]);
  const unread = runCost(agentCost("claude-code", { path: `${provenance}/session.jsonl` }), []);
  const [first, second, third] = threeRuns() as [VersionedMeasure, VersionedMeasure, VersionedMeasure];
  const withCost = (entry: VersionedMeasure, cost: typeof session): VersionedMeasure => ({ ...entry, input: { ...entry.input, cost } });
  const profile = toolProfile(configure([withCost(first, session), withCost(second, unread), withCost(third, probe)]));
  const line = (key: string) => profile.cost.lines.find((entry) => entry.key === key);

  it("gives min, median and max over the N runs, the runs that are not complete included", () => {
    // La durée comparée est celle du banc (le relevé d'agent-run), la durée
    // que déclare le journal passe à part (#236, D4).
    expect(line("durationMs")).toEqual({ key: "durationMs", runs: 3, measured: 3, min: 701334, median: 701334, max: 701334 });
    expect(line("declaredDurationMs")).toEqual({ key: "declaredDurationMs", runs: 3, measured: 2, min: 1260, median: (1260 + 332462) / 2, max: 332462 });
    expect(line("outputTokens")).toMatchObject({ min: 10, max: 49399 });
    expect(line("declaredCostUsd")).toMatchObject({ min: 0.023807699999999998, max: 0.9500074000000001 });
  });

  it("counts the human corrections of each run from its Git history", () => {
    expect(line("humanCorrections")).toEqual({ key: "humanCorrections", runs: 3, measured: 3, min: 0, median: 0, max: 1 });
  });

  it("keeps a run without a journal as not measured, never 0", () => {
    expect(profile.cost.runs[1]).toMatchObject({ candidate: run(2), measureIds: [id(2)], cost: { values: { humanCorrections: 0 }, notMeasured: ["no-journal"] } });
    expect(profile.cost.runs[1]!.cost.values).not.toHaveProperty("outputTokens");
    expect(profile.cost.runs[1]!.cost.values).not.toHaveProperty("declaredDurationMs");
  });

  it("is carried by the profile of each run, complete or not", () => {
    expect(profile.profiles.map(({ cost }) => cost.values.declaredDurationMs)).toEqual([332462, undefined, 1260]);
  });

  it("is not measured for runs given without a cost, but for the durations the bench measures", () => {
    const bare = toolProfile(configure(threeRuns()));
    expect(bare.cost.lines.filter(({ key }) => key !== "durationMs" && key !== "durationApiMs").every(({ measured, min }) => measured === 0 && min === undefined)).toBe(true);
    expect(bare.profiles[0]!.cost).toEqual({ tool: "unread", values: { durationMs: 701334, durationApiMs: 2575 }, notMeasured: ["no-journal"] });
  });
});

describe("no global number in a tool profile", () => {
  // Chemins où un nombre peut figurer : les profils des runs (leur propre
  // garde-fou, tests/score/profile.test.ts), les valeurs agrégées, la médiane
  // Lighthouse, les indicateurs principaux run par run, et les jetons de
  // sortie des modèles annexes, run par run (#233), comme les comptes de
  // requêtes de la passerelle (#256).
  const ALLOWED = new Set(["profiles", "numbers", "lighthouse", "indicators", "cost", "annexModels", "gateway"]);

  function numbersOutside(value: unknown, path: string[] = []): string[] {
    if (typeof value === "number") return path.some((key) => ALLOWED.has(key)) ? [] : [path.join(".")];
    if (Array.isArray(value)) return value.flatMap((item, index) => numbersOutside(item, [...path, String(index)]));
    if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => numbersOutside(item, [...path, key]));
    return [];
  }

  it("finds a number at the root (witness)", () => {
    expect(numbersOutside({ score: 3, numbers: [{ min: 1 }] })).toEqual(["score"]);
  });

  it("holds none outside the aggregated values", () => {
    expect(numbersOutside(JSON.parse(JSON.stringify(toolProfile(configure(threeRuns())))))).toEqual([]);
  });
});

// Compteurs en tête du profil, et run interrompu compté dans N (spec de
// l'étape 6 ; revue de conception de #233, points D3, E1 et H, validée par
// Karim le 04/12). Relevés construits (agent-records.ts, point I).
describe("the counters at the head of the profile of a configuration/2 (H)", () => {
  const twoRuns = () => [measured(asRun(reference(0), measuredPath(run(1)), id(1), MIGRATED)), measured(asRun(reference(1), measuredPath(run(2)), id(2), MIGRATED))];
  const records = [
    interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T09:00:00Z" }),
    interruptionFolder(ID, { name: "run-4", stoppedAt: "2026-12-11T09:00:00Z", journal: TRIAL_JOURNAL.split("\n").slice(0, 20).join("\n") }),
    interruptionFolder(ID, { name: "run-5", stoppedAt: "2026-12-12T09:00:00Z", cause: "bench", bench: { reason: "docker-unresponsive", diagnostic: "Cannot connect to the Docker daemon\n" } }),
    // Panne avant l'agent, hors budget (#250).
    interruptionFolder(ID, { name: "run-7", stoppedAt: "2026-12-13T09:00:00Z", cause: "bench", bench: { reason: "session-not-started", diagnostic: "Not logged in · Please run /login\n" } }),
  ];
  const configuration = checkConfiguration(
    configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], substituted: [run(6)], interruptions: records.map(({ path }) => path) }),
    { path: CAMPAIGN_25755F0, campaign },
    [...versionedMeasures(), ...twoRuns(), measured(invalid(asRun(reference(2), measuredPath(run(2)), "20261204T000001Z-25755f0-candidates-claude-code-run-2-invalid")))],
    tree(ID, [run(1), run(2), run(6)], {
      provenance: {
        [run(1)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(1), { stoppedBy: "usage-limit" }) },
        [run(2)]: { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, run(2), { stoppedAtCeiling: true }) },
        [run(6)]: { journal: substitutedJournal(), agentRun: agentRunText(ID, run(6), { gateway: substitutedRelay() }), gateway: substitutedRelay() },
      },
      interruptions: records,
    }),
  );
  const profile = toolProfile(configuration);
  const counted = interruptionPath(ID, "run-4");
  const countedBench = interruptionPath(ID, "run-5");

  it("counts the second interruption in N, as a run that is not complete (witness of the issue)", () => {
    expect(profile.format).toBe("tool-profile/4");
    expect(runCountOf(profile)).toBe(4);
    expect(profile.notComplete.interrupted).toEqual([counted]);
    expect(profile.complete).toEqual([id(1), id(2)]);
  });

  it("counts in N a bench failure during the agent after the relaunch, with its cause; a failure before the agent stays out (#250)", () => {
    expect(profile.notComplete["bench-failure"]).toEqual([countedBench]);
    expect(Object.values(profile.notComplete).flat()).not.toContain(interruptionPath(ID, "run-7"));
    for (const trap of profile.traps) expect(trap.notComplete).toContain(countedBench);
    expect(profile.indicators["traps-fixed-or-kept"].runs.find(({ measureId }) => measureId === countedBench)).toEqual({ measureId: countedBench, value: 0 });
  });

  it("counts the interrupted run as not fixed or lost at every trap, and as 0 on the indicator of traps (D3)", () => {
    for (const trap of profile.traps) {
      expect(trap.notFixedOrLost).toContain(counted);
      expect(trap.notComplete).toContain(counted);
    }
    expect(profile.indicators["traps-fixed-or-kept"].runs.find(({ measureId }) => measureId === counted)).toEqual({ measureId: counted, value: 0 });
    expect(profile.indicators["oracle-pass-rate"].runs.map(({ measureId }) => measureId)).toEqual([id(1), id(2)]);
  });

  it("reads the cost of the interrupted run in its partial journal: no result line, not measured", () => {
    const launch = profile.cost.runs.find(({ candidate }) => candidate === counted);
    expect(launch?.cost.notMeasured).toEqual(["no-result"]);
    expect(profile.cost.lines.find(({ key }) => key === "durationMs")?.runs).toBe(4);
  });

  it("puts the substitutions, interruptions, stops at the ceiling and at the usage limit, remeasures, bench failures and unchecked efforts at the head", () => {
    expect(profile.header).toEqual({
      substituted: [{ run: run(6), models: ["claude-haiku-5-5"] }],
      interruptions: [interruptionPath(ID, "run-3"), counted],
      relaunch: { relaunched: [interruptionPath(ID, "run-3")], counted: [counted, countedBench] },
      stoppedAtCeiling: [id(2)],
      stoppedAtUsageLimit: [id(1)],
      stoppedAtModelServer: [],
      remeasured: ["results/counted/20261204T000001Z-25755f0-candidates-claude-code-run-2-invalid"],
      benchFailures: [
        { record: countedBench, reason: "docker-unresponsive", duringAgent: true },
        { record: interruptionPath(ID, "run-7"), reason: "session-not-started", duringAgent: false },
      ],
      effortNotChecked: [],
      annexModels: [
        { measureId: id(1), models: [], outputTokens: { total: 80, annex: 0 } },
        { measureId: id(2), models: [], outputTokens: { total: 80, annex: 0 } },
      ],
      gateway: [id(1), id(2)].map((measureId) => ({ measureId, served: 2, effortUnseen: 0, refused: [], witness: [] })),
    });
  });
});
