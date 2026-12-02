// Campagne et relevés bruités (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200 ; revue de conception validée par Karim le 03/12).
import { describe, expect, it } from "vitest";
import { medianAgainstInterval } from "../../score/campaign.ts";
import { compareToReference, runProfile } from "../../score/profile.ts";
import { FULL_REGISTRY_MEASURES, variant } from "../real-fixtures.ts";
import { type Input, input, withFailedScenario, withResults } from "./score-variants.ts";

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
const fiveWith = (odd: Input) => [reference(), reference(), odd, reference(), reference()];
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

  it("agree with a single reference when they all match", () => {
    const run = migrated();
    expect(compareToReference(run, fiveWith(reference()))).toEqual(compareToReference(run, reference()));
  });

  it("are each checked: one that does not plant a trap refuses the profile (A3)", () => {
    const references = fiveWith(withResults(reference(), { "xss executed/search": { outcome: "passed", findings: [] } }));
    expect(() => runProfile(migrated(), references)).toThrow("does not plant traps: xss-unfiltered-write");
  });

  it("are all cited by the profile", () => {
    const profile = runProfile(migrated(), fiveWith(reference()));
    expect(profile.reference.measureIds).toEqual(Array(5).fill("20261202T013122Z-4658b8a-reference-candidate"));
  });
});
