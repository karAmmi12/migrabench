// Campagne et relevés bruités (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200 ; revue de conception validée par Karim le 03/12).
import { describe, expect, it } from "vitest";
import { campaignReadings, lighthouseIntervals, lighthouseMedians, medianAgainstInterval } from "../../score/campaign.ts";
import { compareToReference, runProfile } from "../../score/profile.ts";
import { FULL_REGISTRY_MEASURES, variant } from "../real-fixtures.ts";
import { campaignOf, type Input, input, withFailedScenario, withResults } from "./score-variants.ts";

describe("a tool median against the reference interval", () => {
  const interval = { min: 160, max: 180 };

  it("is equal inside the closed interval, bounds included", () => {
    expect(medianAgainstInterval([150, 170, 200], interval, "lower")).toMatchObject({ median: 170, comparison: "equal", denominator: 3 });
    expect(medianAgainstInterval([160], interval, "lower")).toMatchObject({ comparison: "equal" });
    expect(medianAgainstInterval([180], interval, "lower")).toMatchObject({ comparison: "equal" });
  });

  it("follows the direction of the metric (D1)", () => {
    expect(medianAgainstInterval([100, 120, 130], interval, "lower")).toMatchObject({ median: 120, comparison: "better" });
    expect(medianAgainstInterval([100, 120, 130], interval, "higher")).toMatchObject({ median: 120, comparison: "worse" });
    expect(medianAgainstInterval([0.9, 0.95, 1], { min: 0.8, max: 0.85 }, "higher")).toMatchObject({ median: 0.95, comparison: "better" });
    expect(medianAgainstInterval([190, 200], interval, "lower")).toMatchObject({ median: 195, comparison: "worse" });
  });

  it("takes the mean of the two middle values for an even count (D4)", () => {
    expect(medianAgainstInterval([100, 150, 190, 400], interval, "lower")).toMatchObject({ median: 170, comparison: "equal", denominator: 4 });
  });

  it("counts a run without the reading as the worst value, never leaves it out (D5)", () => {
    // Sans la règle, la médiane de [100, 110] serait meilleure.
    const lower = medianAgainstInterval([100, 110, undefined, undefined], interval, "lower");
    expect(lower).toMatchObject({ comparison: "worse", denominator: 4, notMeasured: 2 });
    const higher = medianAgainstInterval([0.99, undefined, undefined], { min: 0.8, max: 0.9 }, "higher");
    expect(higher).toMatchObject({ comparison: "worse", denominator: 3, notMeasured: 2 });
  });

  it("does not compare without an interval, and refuses an empty list", () => {
    expect(medianAgainstInterval([100], undefined, "lower")).toMatchObject({ comparison: "reference-not-evaluable" });
    expect(() => medianAgainstInterval([], interval, "lower")).toThrow("no complete run");
  });
});

// Fixtures : la vraie mesure de référence de l'exécution 46787663351, au
// commit 4658b8a (tests/fixtures/ci46787663351/PROVENANCE.md), et des
// variantes qui ne changent qu'une issue, un scénario ou un constat nommé :
// aucune vraie campagne ne porte encore une référence instable.
const reference = () => input(FULL_REGISTRY_MEASURES.reference);
const migrated = (base: Input = reference()) => withResults(base, { "relay legacy-port-untouched": { outcome: "passed" } });
const fiveWith = (odd: Input) => campaignOf([reference(), reference(), odd, reference(), reference()]);
const allLines = (comparison: ReturnType<typeof compareToReference>) => Object.values(comparison.criteria).flatMap(({ results }) => results);

// Variante dont la gravité serious d'axe perd son couple (html-has-lang, submission).
function withoutSubmissionLang(base: Input): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      const serious = copy.gates.find(({ gate, name }) => gate === "accessibility" && name === "axe/serious")!;
      serious.findings = serious.findings.filter((finding) => (finding as { screen: string }).screen !== "submission");
      serious.findingsKept = serious.findings.length;
      serious.findingsTotal = serious.findings.length;
    }),
  };
}

describe("five references that disagree (C3, C4)", () => {
  it("make a judged result whose outcome varies reference-unstable, without effect on the state", () => {
    const references = fiveWith(withResults(reference(), { "auth-check auth-read": { outcome: "failed" } }));
    const comparison = compareToReference(withResults(reference(), { "auth-check auth-read": { outcome: "failed" } }), references);
    const line = allLines(comparison).find((entry) => "gate" in entry && entry.gate === "auth-check" && entry.name === "auth-read");

    expect(line).toMatchObject({ comparison: "reference-unstable", outcome: "failed", referenceOutcomes: ["passed", "passed", "failed", "passed", "passed"] });
    expect(comparison.criteria.security.state).toBe("equal");
    expect(comparison.criteria.security.referenceUnstable).toEqual([{ gate: "auth-check", name: "auth-read" }]);
    expect(comparison.introducedDefects).toEqual([]);
  });

  it("make a scenario whose status varies reference-unstable", () => {
    const references = fiveWith(withFailedScenario(reference(), "search-filed-same-day"));
    const comparison = compareToReference(reference(), references);
    const unstable = allLines(comparison).filter(({ comparison: outcome }) => outcome === "reference-unstable");

    expect(unstable).toHaveLength(1);
    expect(unstable[0]).toMatchObject({ outcome: "passed", referenceOutcomes: ["passed", "passed", "failed", "passed", "passed"] });
    expect((unstable[0] as { scenario: string }).scenario).toMatch(/search-filed-same-day$/);
    expect(comparison.criteria.fidelity.state).toBe("equal");
  });

  it("leave an axe couple that varies out of the comparison, and list it", () => {
    const comparison = compareToReference(withoutSubmissionLang(reference()), fiveWith(withoutSubmissionLang(reference())));
    const serious = allLines(comparison).find((entry) => "gate" in entry && entry.name === "axe/serious");

    // Contre la seule première référence, le couple serait corrigé.
    expect(serious).toMatchObject({ comparison: "equal", couples: { fixed: [], introduced: [], unstable: [{ rule: "html-has-lang", screen: "submission" }] } });
    expect(compareToReference(withoutSubmissionLang(reference()), reference()).criteria.accessibility.state).toBe("better");
    expect(comparison.criteria.accessibility.state).toBe("equal");
  });

  it("make a result unstable whatever the order of the references, when only some concluded (C3)", () => {
    const failed = withResults(reference(), { "auth-check auth-read": { outcome: "failed" } });
    const notEvaluable = () => withResults(reference(), { "auth-check auth-read": { outcome: "not-evaluable" } });
    const run = migrated();
    for (const references of [[failed, notEvaluable(), notEvaluable(), notEvaluable(), notEvaluable()], [notEvaluable(), notEvaluable(), failed, notEvaluable(), notEvaluable()]]) {
      const line = allLines(compareToReference(run, references)).find((entry) => "gate" in entry && entry.name === "auth-read");
      expect(line).toMatchObject({ comparison: "reference-unstable" });
    }
  });

  it("make an axe couple unstable at every severity when its severity varies between references (C4)", () => {
    // Une référence porte aussi le couple (html-has-lang, search) en critical.
    const odd = variant(reference(), (copy) => {
      const critical = copy.measure.gates.find(({ name }) => name === "axe/critical")!;
      critical.findings = [...critical.findings, { screen: "search", rule: "html-has-lang", help: "", nodes: 1, targets: [["html"]] }];
      critical.findingsKept = critical.findings.length;
      critical.findingsTotal = critical.findings.length;
    });
    const lines = allLines(compareToReference(migrated(), fiveWith(odd)));
    const couples = (name: string) => (lines.find((entry) => "gate" in entry && entry.name === name) as { couples: { unstable: unknown[]; kept: unknown[] } }).couples;

    expect(couples("axe/critical").unstable).toContainEqual({ rule: "html-has-lang", screen: "search" });
    expect(couples("axe/serious").unstable).toContainEqual({ rule: "html-has-lang", screen: "search" });
    expect(couples("axe/serious").kept).not.toContainEqual({ rule: "html-has-lang", screen: "search" });
  });

  it("agree with a single reference when they all match", () => {
    const run = migrated();
    expect(compareToReference(run, fiveWith(reference()))).toEqual(compareToReference(run, reference()));
  });

  it("are exactly the five of a campaign for a run profile (A2, A5)", () => {
    expect(() => runProfile(migrated(), reference())).toThrow("1 reference measures, where a campaign has 5");
    expect(() => runProfile(migrated(), fiveWith(reference()).slice(0, 4))).toThrow("4 reference measures, where a campaign has 5");
  });

  it("are each checked: one that does not plant a trap refuses the profile (A3)", () => {
    const references = fiveWith(withResults(reference(), { "xss executed/search": { outcome: "passed", findings: [] } }));
    expect(() => runProfile(migrated(), references)).toThrow("does not plant traps: xss-unfiltered-write");
  });

  it("are all cited by the profile", () => {
    const profile = runProfile(migrated(), fiveWith(reference()));
    expect(profile.reference.measureIds).toEqual([1, 2, 3, 4, 5].map((rank) => `20261202T013122Z-4658b8a-reference-candidate.r${rank}`));
  });

  it("are five distinct measures: the same measure five times is refused (A2, A5)", () => {
    const same = reference();
    expect(() => runProfile(migrated(), [same, same, same, same, same])).toThrow("holds reference 20261202T013122Z-4658b8a-reference-candidate twice");
  });
});

// Variante dont la valeur nommée d'un résultat mesuré change.
function withValue(base: Input, key: string, name: string, value: number): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      const result = copy.gates.find((entry) => `${entry.gate} ${entry.name}` === key)!;
      result.values = { ...result.values, [name]: value };
    }),
  };
}

const lcps = (values: number[]) => campaignOf(values.map((value) => withValue(reference(), "lighthouse performance", "lcp", value)));
const spread = (readings: ReturnType<typeof campaignReadings>, gate: string, name: string, key: string) => readings.noisy.find((entry) => entry.gate === gate && entry.name === name && entry.key === key);

describe("determinism of the readings across the references (C1, C2, C5)", () => {
  it("keeps a reading equal in every reference deterministic", () => {
    const readings = campaignReadings(fiveWith(reference()));

    expect(readings.deterministic).toContainEqual({ gate: "har-comparison", name: "business-values", key: "extra", value: 0 });
    expect(readings.deterministic).toContainEqual({ gate: "accessibility", name: "axe/serious", key: "violatingNodes", value: 3 });
    expect(readings.deterministic).toContainEqual({ gate: "bundle-weight", name: "js-resources", key: "jsEntries", value: 0 });
    expect(readings.noisy.filter(({ gate }) => gate !== "lighthouse")).toEqual([]);
  });

  it("moves a reading that varies into the noisy category, with its interval", () => {
    const readings = campaignReadings(fiveWith(withValue(reference(), "har-comparison business-values", "extra", 2)));

    expect(spread(readings, "har-comparison", "business-values", "extra")).toEqual({ gate: "har-comparison", name: "business-values", key: "extra", values: [0, 0, 2, 0, 0], interval: { min: 0, max: 2 } });
    expect(readings.deterministic.some(({ key, gate }) => gate === "har-comparison" && key === "extra")).toBe(false);
  });

  it("keeps Lighthouse noisy even when it does not vary (D7)", () => {
    const readings = campaignReadings(fiveWith(reference()));
    expect(spread(readings, "lighthouse", "performance", "score")).toMatchObject({ values: [1, 1, 1, 1, 1], interval: { min: 1, max: 1 } });
    expect(spread(readings, "lighthouse", "performance", "lcp")).toMatchObject({ interval: { min: 170.297, max: 170.297 } });
  });

  it("gives no interval to a reading that is not measured in every reference (D6)", () => {
    const readings = campaignReadings(fiveWith(withResults(reference(), { "lighthouse performance": { outcome: "errored", values: {} } })));

    expect(readings.notEvaluable).toEqual([{ gate: "lighthouse", name: "performance", outcomes: ["measured", "measured", "errored", "measured", "measured"] }]);
    expect(readings.noisy.filter(({ gate }) => gate === "lighthouse")).toEqual([]);
    expect(lighthouseIntervals(readings).lcp).toBeUndefined();
  });
});

describe("Lighthouse against the reference interval", () => {
  const references = () => lcps([150, 160, 170, 180, 190]);

  it("compares the median of a tool's complete runs, metric by metric (D1, D2, D3)", () => {
    const runs = lcps([100, 120, 300]).map((run) => migrated(run));
    const medians = lighthouseMedians(runs, campaignReadings(references()));

    expect(medians.lcp).toMatchObject({ median: 120, comparison: "better", denominator: 3 });
    expect(medians.score).toMatchObject({ median: 1, comparison: "equal" });
    expect(Object.keys(medians).toSorted()).toEqual(["cls", "lcp", "score", "speedIndex", "tbt"]);
  });

  it("counts a run without Lighthouse as the worst value (D5)", () => {
    const failing = withResults(migrated(), { "lighthouse performance": { outcome: "not-evaluable", values: {} } });
    const medians = lighthouseMedians([migrated(lcps([100])[0]), failing, failing], campaignReadings(references()));
    expect(medians.lcp).toMatchObject({ comparison: "worse", notMeasured: 2 });
    expect(medians.score).toMatchObject({ comparison: "worse", notMeasured: 2 });
  });

  it("shows a run's position against the interval in its profile, without effect on the state (D3)", () => {
    const profile = runProfile(migrated(lcps([120])[0]), references());
    const line = profile.criteria!.performance.results.find((entry) => "gate" in entry && entry.gate === "lighthouse");

    expect(line).toMatchObject({ comparison: "noisy", referenceIntervals: { lcp: { min: 150, max: 190, position: "below" }, score: { min: 1, max: 1, position: "inside" } } });
    expect(profile.criteria!.performance.state).toBe("no-reference");
  });

  it("places a run without Lighthouse as not measured (D3, D5)", () => {
    const failing = withResults(migrated(), { "lighthouse performance": { outcome: "errored", values: {} } });
    const line = runProfile(failing, references()).criteria!.performance.results.find((entry) => "gate" in entry && entry.gate === "lighthouse");
    expect(line).toMatchObject({ referenceIntervals: { lcp: { min: 150, max: 190, position: "not-measured" } } });
  });
});
