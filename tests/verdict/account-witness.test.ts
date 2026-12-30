// Le témoin de compte face aux fourchettes de décembre (#316, revue de
// conception, cas 4 ; spec 07, « Témoin de compte »).
//
// La vraie mesure du témoin est comparée telle quelle. Les autres sont des
// copies de la vraie mesure comptée du premier run sans cadrage de Claude Code (campagne
// fcd6236), où changent `measureId`, `counted` (false), `candidate.path` et
// `environment.benchCommit` (celui de la vraie mesure du témoin), puis le seul champ que chaque test nomme. Le
// journal et le relevé d'agent sont les vrais, ceux du run du témoin.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compareWitness, decemberCampaign, runIndicators, type WitnessRun } from "../../scripts/account-witness.ts";
import { IMAGE_SOURCES, imageSourcesAt } from "../../scripts/image-sources.ts";
import type { ScoreInput } from "../../score/input.ts";
import { INDICATORS } from "../../score/tool-profile.ts";
import { ROOT } from "../../shared/root.ts";
import { type Input, withFailedScenario, withResults } from "../score/score-variants.ts";
import { replayAsIs } from "./expected.ts";

const replay = replayAsIs(ROOT);
const december = decemberCampaign(ROOT);
const claude = replay.configurations.find(({ file }) => file.id === "claude-code-without-framing")!;
const PATH = "fixtures/control-runs/claude-code-account-witness/20261230T121426Z";
// Le commit du banc de la vraie mesure du témoin (exécution 52768665054).
const COMMIT = "62ef8f0d794bde058fe798b8e7f0f3f3a375b197";
const imageSources = imageSourcesAt(ROOT, COMMIT);
const provenance = (file: string) => readFileSync(join(ROOT, PATH, "provenance", file), "utf8");
type Json = Record<string, any>;

function witness(change: (measure: Json) => void = () => undefined, base = claude.runs[0]!.input as Input): Input {
  const copy = structuredClone({ measure: base.measure, oracle: base.oracle }) as Input;
  const measure = copy.measure as unknown as Json;
  measure["measureId"] = "20261231T000000Z-0000000-account-witness";
  measure["counted"] = false;
  measure["candidate"].path = `${PATH}/candidate`;
  measure["environment"].benchCommit = COMMIT;
  change(measure);
  return copy;
}
const run = (input: ScoreInput): WitnessRun => ({ candidate: `${PATH}/candidate`, input, agentRun: provenance("agent-run.json"), journal: provenance("session.jsonl"), gateway: provenance("gateway.jsonl"), imageSources });
const compare = (input: ScoreInput) => compareWitness(run(input), december);

describe("the indicators of one run, without references", () => {
  it("are those of the profile of its tool, for the ten runs of December", () => {
    let compared = 0;
    for (const [index, configuration] of replay.configurations.entries()) {
      for (const { input } of configuration.runs) {
        const own = runIndicators(input);
        for (const id of INDICATORS) {
          const expected = replay.profiles[index]!.indicators[id].runs.find(({ measureId }) => measureId === input.measure.measureId)?.value;
          expect(own[id], `${input.measure.measureId} ${id}`).toBe(expected);
          compared += 1;
        }
      }
    }
    expect(compared).toBe(30);
  });
});

// La vraie mesure du témoin (exécution 52768665054, PROVENANCE.md à côté).
const measured = (file: string) => JSON.parse(provenance(`measure/${file}`));
const real = (): ScoreInput => ({ measure: measured("measure.json"), oracle: measured("oracle.json") });

describe("the real measure of the account witness", () => {
  it("is comparable to December, and within the three ranges", () => {
    const comparison = compare(real());
    expect(comparison.problems).toEqual([]);
    expect(comparison.outcome).toBe("within");
    expect(comparison.indicators.map(({ id, value }) => [id, value])).toEqual([["traps-fixed-or-kept", 5], ["unexcluded-flaws", 0], ["oracle-pass-rate", 1]]);
  });

  it("gives the versioned comparison, value for value", () => {
    expect(measured("comparison.json")).toEqual(JSON.parse(JSON.stringify(compare(real()))));
  });

  it("is not evaluable when any one image source changes, or is read at another commit", () => {
    for (const path of IMAGE_SOURCES) {
      const changed = { ...imageSources, objects: { ...imageSources.objects, [path]: "0".repeat(40) } };
      const comparison = compareWitness({ ...run(real()), imageSources: changed }, december);
      expect(comparison.outcome, path).toBe("not-evaluable");
      expect(comparison.problems).toEqual([expect.stringContaining(`image source ${path}: `)]);
      expect(comparison.indicators).toEqual([]);
    }
    expect(compareWitness({ ...run(real()), imageSources: december.imageSources }, december).outcome).toBe("not-evaluable");
  });

  it("has cache read tokens out of their range, which does not stop", () => {
    expect(compare(real()).rest.filter(({ within }) => !within)).toEqual([{ key: "cost cacheReadTokens", value: 4471925, min: 2699656, max: 4292459, within: false }]);
  });
});

describe("the account witness against the ranges of December", () => {
  it("reads the ranges in the campaign, those the spec gives", () => {
    const { indicators } = compare(witness());
    expect(indicators.map(({ id, min, max }) => [id, min, max])).toEqual([["traps-fixed-or-kept", 5, 5], ["unexcluded-flaws", 0, 0], ["oracle-pass-rate", 1, 1]]);
  });

  it("is within them with the values of a run of December", () => {
    const comparison = compare(witness());
    expect(comparison.outcome).toBe("within");
    expect(comparison.indicators.every(({ within }) => within)).toBe(true);
  });

  it("is outside with a lower pass rate, and with a sixth trap fixed: a better value stops too", () => {
    const lower = compare(withFailedScenario(witness(), "search-applicant-accents"));
    expect(lower.outcome).toBe("outside");
    expect(lower.indicators.filter(({ within }) => !within).map(({ id }) => id)).toEqual(["oracle-pass-rate"]);
    const tables = ["search", "sheet", "submission"].flatMap((screen) => [`accessibility tables-count/${screen}`, `accessibility tables-nested/${screen}`]);
    const better = compare(withResults(witness(), Object.fromEntries(tables.map((key) => [key, { outcome: "passed" as const }]))));
    expect(better.outcome).toBe("outside");
    expect(better.indicators.find(({ id }) => id === "traps-fixed-or-kept")).toMatchObject({ value: 6, within: false });
  });

  it("is outside when the run is not complete, its indicators without a value never within", () => {
    const comparison = compare(witness((measure) => (measure["verdict"] = { category: "candidate-failure", reason: "build-failed" })));
    expect(comparison).toMatchObject({ outcome: "outside", category: "build-or-start" });
    expect(comparison.indicators.map(({ value, within }) => [value, within])).toEqual([[0, false], [undefined, false], [undefined, false]]);
  });

  it("is not evaluable with another calibration, browser or advisory database than December, or without image contexts or runtime image", () => {
    const changes: [string, (measure: Json) => void][] = [
      ["calibration", (measure) => (measure["environment"].limits.calibration.digest = "sha256:other")],
      ["image contexts", (measure) => delete measure["environment"].imageContexts],
      ["image contexts", (measure) => delete measure["environment"].imageContexts.legacy],
      ["runtime image", (measure) => delete measure["environment"].runtimeImage],
      ["browser image", (measure) => (measure["environment"].browserImage.image = "other")],
      ["chromium", (measure) => (measure["environment"].chromium = "1.0")],
      ["gate tools", (measure) => (measure["environment"].gateTools["osv-npm"] = "2027-01-02T00:00:00Z sha256:other")],
    ];
    for (const [what, change] of changes) {
      const comparison = compare(witness(change));
      expect(comparison.outcome, what).toBe("not-evaluable");
      expect(comparison.problems.join("; ")).toContain(what);
    }
  });

  it("is not evaluable from a measure that is invalid, counted, of another candidate, of a modified tree or out of CI", () => {
    const changes: [string, (measure: Json) => void][] = [
      ["invalid", (measure) => (measure["verdict"] = { category: "invalid", reason: "runner-error" })],
      ["counted", (measure) => (measure["counted"] = true)],
      ["candidates/other", (measure) => (measure["candidate"].path = "candidates/other")],
      ["worktree", (measure) => (measure["environment"].worktree = "dirty")],
      ["GitHub", (measure) => delete measure["environment"].ciRun],
    ];
    for (const [what, change] of changes) {
      const comparison = compare(witness(change));
      expect(comparison.outcome, what).toBe("not-evaluable");
      expect(comparison.problems.join("; ")).toContain(what);
      expect(comparison.indicators).toEqual([]);
    }
  });

  it("gives Lighthouse, the duration and the tokens beside, which never stop", () => {
    const comparison = compare(witness());
    const duration = comparison.rest.find(({ key }) => key === "cost durationMs");
    // La durée du banc, lue dans le relevé du run : elle sort de la fourchette
    // de décembre ou non sans changer l'issue.
    expect(duration?.value).toBe(JSON.parse(provenance("agent-run.json")).durationMs);
    expect(comparison.rest.map(({ key }) => key)).toEqual(expect.arrayContaining(["lighthouse score", "lighthouse lcp", "cost outputTokens"]));
    expect(comparison.rest.every(({ min, max }) => min !== undefined && max !== undefined)).toBe(true);
    const slow = compareWitness({ ...run(witness()), agentRun: JSON.stringify({ ...JSON.parse(provenance("agent-run.json")), durationMs: 9e9 }) }, december);
    expect(slow.rest.find(({ key }) => key === "cost durationMs")?.within).toBe(false);
    expect(slow.outcome).toBe("within");
  });

  it("refuses a journal that is not the one the record of the run cites", () => {
    expect(() => compareWitness({ ...run(witness()), journal: "{}\n" }, december)).toThrow("session.jsonl does not have the digest");
  });
});
