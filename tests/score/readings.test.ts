// Relevés déterministes (spec de l'étape 5, « Relevés déterministes »,
// ADR 0011, #199) : comparaison HAR et ensembles (règle, écran) d'axe.
//
// Fixtures : les vraies mesures locales de #133 au commit a841fed
// (tests/fixtures/local-a841fed/PROVENANCE.md), et celles de l'exécution
// 46787663351 (tests/fixtures/ci46787663351/PROVENANCE.md) pour un axe non
// évaluable. Variantes signalées (décision de Karim du 02/12 sur #199) :
// aucune vraie mesure ne présente un jeton anti-CSRF, une règle axe corrigée
// et une autre introduite, une gravité qui change ou des constats tronqués.
// Chaque variante part d'une vraie mesure et ne change que ce qu'elle regarde.
import type { JSONReport } from "@playwright/test/reporter";
import { describe, expect, it } from "vitest";
import type { GateResult } from "../../gates/result.ts";
import { compareToReference, runProfile as profileOf, ScoreError, type ScoreInput } from "../../score/profile.ts";
import { HAR_JUDGING, HAR_TO_INTERPRET } from "../../score/readings.ts";
import { FULL_REGISTRY_MEASURES, READING_MEASURES, readJsonFixture, readMeasure, type RecordedMeasure, variant } from "../real-fixtures.ts";
import { campaignOf } from "./score-variants.ts";

// Une campagne a cinq références (#200, points A2, A5) : ces tests, écrits
// pour une référence, la présentent cinq fois sous cinq identifiants, ce qui
// revient au même quand
// elles concordent (tests/score/campaign.test.ts, « agree with a single
// reference »).
const runProfile = (run: Parameters<typeof profileOf>[0], reference: Parameters<typeof profileOf>[0], ...rest: Parameters<typeof profileOf> extends [unknown, unknown, ...infer R] ? R : never) =>
  profileOf(run, campaignOf(Array.from({ length: 5 }, () => reference)), ...rest);

interface Input extends ScoreInput {
  measure: RecordedMeasure;
}

function input(measure: { results: string }): Input {
  return { measure: readMeasure(measure), oracle: readJsonFixture<JSONReport>(`${measure.results}/oracle.json`) };
}

const reference = () => input(READING_MEASURES.reference);

// Variante d'une mesure : `change` reçoit le résultat nommé, dans un clone.
function changing(base: Input, key: string, change: (result: GateResult) => void): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      const result = copy.gates.find(({ gate, name }) => `${gate} ${name}` === key);
      if (result === undefined) throw new Error(`No result ${key} in the measure`);
      change(result);
    }),
  };
}

const har = "har-comparison business-values";

type Line = { gate?: string; name?: string; counter?: string; comparison: string };
function lines(comparison: ReturnType<typeof compareToReference>, criterion: "fidelity" | "accessibility"): Line[] {
  return comparison.criteria[criterion].results as Line[];
}
const harLine = (comparison: ReturnType<typeof compareToReference>, counter: string) => lines(comparison, "fidelity").find((line) => line.gate === "har-comparison" && line.counter === counter);
const axeLine = (comparison: ReturnType<typeof compareToReference>, impact: string) => lines(comparison, "accessibility").find((line) => line.name === `axe/${impact}`) as Line & Record<string, unknown>;

describe("HAR comparison", () => {
  it("names every counter of the gate, judging or to interpret", () => {
    const values = reference().measure.gates.find(({ gate }) => gate === "har-comparison")?.values ?? {};

    expect([...HAR_JUDGING, ...HAR_TO_INTERPRET].toSorted()).toEqual(Object.keys(values).toSorted());
    expect([...HAR_JUDGING]).toEqual(["unreadBodies", "extraDatasetOnWrites"]);
  });

  it("is equal for the legacy against itself, and shows the other counters to interpret", () => {
    const comparison = compareToReference(reference(), reference());

    expect(harLine(comparison, "unreadBodies")).toMatchObject({ comparison: "equal", values: { unreadBodies: 0 } });
    expect(harLine(comparison, "extraDatasetOnWrites")).toMatchObject({ comparison: "equal" });
    for (const counter of HAR_TO_INTERPRET) expect(harLine(comparison, counter)).toMatchObject({ comparison: "to-interpret" });
    expect(comparison.criteria.fidelity.state).toBe("equal");
  });

  // Témoin de l'issue : un corps non lu n'est jamais neutre.
  it("makes unread bodies worse than the legacy, never neutral, and an introduced defect", () => {
    const comparison = compareToReference(input(READING_MEASURES.harBlob), reference());

    expect(harLine(comparison, "unreadBodies")).toMatchObject({ comparison: "worse", values: { unreadBodies: 41 } });
    expect(comparison.criteria.fidelity.state).toBe("worse");
    expect(comparison.criteria.fidelity.worse).toEqual([{ gate: "har-comparison", name: "business-values", counter: "unreadBodies" }]);
    const defect = comparison.introducedDefects.find((entry) => "counter" in entry);
    expect(defect).toMatchObject({ gate: "har-comparison", name: "business-values", counter: "unreadBodies", values: { unreadBodies: 41 } });
    expect(defect).not.toHaveProperty("truncatedFindings");
    expect((defect as { findings: unknown[] }).findings).toHaveLength(41);
  });

  it("makes dataset values sent on writes worse than the legacy, with the values in cause", () => {
    const comparison = compareToReference(input(READING_MEASURES.harFullDossier), reference());

    expect(harLine(comparison, "extraDatasetOnWrites")).toMatchObject({ comparison: "worse", values: { extraDatasetOnWrites: 18 } });
    expect(harLine(comparison, "unreadBodies")).toMatchObject({ comparison: "equal" });
    const defect = comparison.introducedDefects.find((entry) => "counter" in entry) as { findings: { kind: string }[] };
    expect(defect.findings.length).toBeGreaterThan(0);
    expect(defect.findings.every(({ kind }) => kind === "extra-dataset")).toBe(true);
  });

  // Revue de normes de #199 (variante) : la troncature des constats se voit
  // dans le défaut introduit.
  it("shows the truncation of the findings in a counter defect", () => {
    const run = changing(input(READING_MEASURES.harBlob), har, (result) => void Object.assign(result, { findingsTotal: 60 }));
    const defect = compareToReference(run, reference()).introducedDefects.find((entry) => "counter" in entry);

    expect(defect).toMatchObject({ counter: "unreadBodies", truncatedFindings: { kept: 41, total: 60 } });
  });

  // Témoin de l'issue (variante) : un jeton anti-CSRF gonfle `extraOnWrites`
  // et `extra`, sans valeur du jeu de données.
  it("leaves the state unchanged for an anti-CSRF token that inflates extraOnWrites", () => {
    const csrf = changing(reference(), har, (result) => {
      Object.assign(result.values, { extra: 23, extraOnWrites: 23, extraOnPassed: 23 });
      result.findings.push({ kind: "extra", scenario: "remise-instructeur", on: "writes", value: "3f9a1c0e", length: 8 });
    });
    const comparison = compareToReference(csrf, reference());

    expect(harLine(comparison, "extraOnWrites")).toMatchObject({ comparison: "to-interpret", values: { extraOnWrites: 23 } });
    expect(comparison.criteria.fidelity.state).toBe("equal");
    expect(comparison.introducedDefects).toEqual([]);
  });

  // Revue de conception de #199, point 5 (variante).
  it("shows foreign origins to interpret, without effect", () => {
    const foreign = changing(reference(), har, (result) => void (result.values["foreignOrigins"] = 1));
    const comparison = compareToReference(foreign, reference());

    expect(harLine(comparison, "foreignOrigins")).toMatchObject({ comparison: "to-interpret", values: { foreignOrigins: 1 } });
    expect(comparison.criteria.fidelity.state).toBe("equal");
  });

  // Point 1 (variante) : jamais de 0 supposé.
  it.each(["not-evaluable", "errored"] as const)("makes a %s comparison worse on both judging counters, and an introduced defect", (outcome) => {
    // Forme d'`errored()` (gates/result.ts) : une erreur porte son étape et sa cause.
    const error = { stage: "on-candidate", cause: "exception", message: "HAR unreadable" } as const;
    const run = changing(reference(), har, (result) => {
      Object.assign(result, { outcome, examined: 0, values: {}, findings: [], findingsKept: 0, findingsTotal: 0, ...(outcome === "errored" ? { error } : {}) });
    });
    const comparison = compareToReference(run, reference());

    for (const counter of HAR_JUDGING) expect(harLine(comparison, counter)).toMatchObject({ comparison: "worse", values: {} });
    expect(comparison.introducedDefects).toEqual([{ gate: "har-comparison", name: "business-values", outcome, referenceOutcome: "measured", findings: [], ...(outcome === "errored" ? { error } : {}) }]);
  });

  // Point 2 (variantes) : le legacy vaut 0 par construction.
  it("refuses a reference whose judging counter is not 0, or whose comparison is not measured", () => {
    const unread = changing(reference(), har, (result) => void (result.values["unreadBodies"] = 1));
    expect(() => compareToReference(reference(), unread)).toThrow(ScoreError);
    expect(() => compareToReference(reference(), unread)).toThrow("Reference 20261201T232952Z-a841fed-reference-candidate has unreadBodies 1 in its HAR comparison, where the legacy gives 0");

    const notMeasured = changing(reference(), har, (result) => void ((result as { outcome: string }).outcome = "not-evaluable"));
    expect(() => compareToReference(reference(), notMeasured)).toThrow("HAR comparison is not-evaluable");
  });

  it("refuses a measured comparison without one of its counters", () => {
    const partial = changing(reference(), har, (result) => void delete result.values["extraDatasetOnWrites"]);

    expect(() => compareToReference(partial, reference())).toThrow("has no counter extraDatasetOnWrites in its HAR comparison");
  });
});

describe("axe couples", () => {
  // Constat d'axe tel que la porte l'écrit (gates/accessibility.ts).
  const finding = (screen: string, rule: string) => ({ screen, rule, help: rule, nodes: 1, targets: [["html"]] });
  const axe = (impact: string) => `accessibility axe/${impact}`;

  it("is equal for the legacy against itself, couple by couple", () => {
    const comparison = compareToReference(reference(), reference());

    expect(axeLine(comparison, "serious")).toMatchObject({
      comparison: "equal",
      couples: { fixed: [], introduced: [], kept: [{ rule: "html-has-lang", screen: "search" }, { rule: "html-has-lang", screen: "sheet" }, { rule: "html-has-lang", screen: "submission" }] },
    });
    expect(axeLine(comparison, "critical")).toMatchObject({ comparison: "equal", couples: { kept: [{ rule: "image-alt", screen: "search" }] } });
  });

  it("makes the trial candidate better: every legacy couple fixed, none introduced", () => {
    const run = input(READING_MEASURES.trial);
    const profile = runProfile(run, reference());

    expect(profile.category).toBe("complete");
    const comparison = { criteria: profile.criteria!, introducedDefects: profile.introducedDefects! };
    expect(axeLine(comparison, "critical")).toMatchObject({ comparison: "better", couples: { fixed: [{ rule: "image-alt", screen: "search" }], introduced: [] } });
    expect(axeLine(comparison, "serious")).toMatchObject({ comparison: "better" });
    expect(axeLine(comparison, "moderate")).toMatchObject({ comparison: "equal" });
    expect(profile.criteria?.accessibility.state).toBe("better");
  });

  // Témoin de l'issue (variante) : une règle corrigée, une autre introduite,
  // de même gravité.
  it("gives mixed to a candidate that fixes a legacy rule and introduces another of the same impact, the new one an introduced defect", () => {
    const run = changing(reference(), axe("serious"), (result) => {
      result.findings = [finding("search", "html-has-lang"), finding("sheet", "html-has-lang"), finding("sheet", "color-contrast")];
    });
    const comparison = compareToReference(run, reference());

    expect(axeLine(comparison, "serious")).toMatchObject({
      comparison: "mixed",
      couples: { fixed: [{ rule: "html-has-lang", screen: "submission" }], introduced: [{ rule: "color-contrast", screen: "sheet" }] },
    });
    expect(comparison.criteria.accessibility.state).toBe("mixed");
    expect(comparison.criteria.accessibility.better).toEqual([{ gate: "accessibility", name: "axe/serious" }]);
    expect(comparison.criteria.accessibility.worse).toEqual([{ gate: "accessibility", name: "axe/serious" }]);
    expect(comparison.introducedDefects).toEqual([
      { gate: "accessibility", name: "axe/serious", couple: { rule: "color-contrast", screen: "sheet" }, outcome: "failed", referenceOutcome: "failed", findings: [finding("sheet", "color-contrast")] },
    ]);
  });

  // Point 10 : vraie mesure du legacy.
  it("marks the incomplete nodes to interpret", () => {
    const line = axeLine(compareToReference(reference(), reference()), "serious");

    expect(line["toInterpret"]).toEqual(["incomplete", "search.incomplete", "sheet.incomplete", "submission.incomplete"]);
  });

  it("shows violatingNodes without effect on the state", () => {
    const run = changing(reference(), axe("critical"), (result) => {
      Object.assign(result.values, { violatingNodes: 7, "search.violatingNodes": 7 });
    });
    const comparison = compareToReference(run, reference());

    expect(axeLine(comparison, "critical")).toMatchObject({ comparison: "equal", values: { violatingNodes: 7 } });
    expect(comparison.criteria.accessibility.state).toBe("equal");
  });

  // Point 8 (variante) : l'ADR à la lettre, gravité par gravité.
  it("reads a couple that changes impact as fixed at the old impact and introduced at the new one", () => {
    const moved = changing(reference(), axe("serious"), (result) => {
      result.findings = [finding("sheet", "html-has-lang"), finding("submission", "html-has-lang")];
    });
    const run = changing(moved, axe("moderate"), (result) => {
      (result as { outcome: string }).outcome = "failed";
      result.findings = [finding("search", "html-has-lang")];
    });
    const comparison = compareToReference(run, reference());

    expect(axeLine(comparison, "serious")).toMatchObject({ comparison: "better" });
    expect(axeLine(comparison, "moderate")).toMatchObject({ comparison: "worse", couples: { introduced: [{ rule: "html-has-lang", screen: "search" }] } });
    expect(comparison.criteria.accessibility.state).toBe("mixed");
  });

  // Point 6 : vraie mesure, aucun écran servi.
  it("makes a gravity the candidate could not evaluate worse, crediting no legacy couple as fixed", () => {
    const comparison = compareToReference(input(FULL_REGISTRY_MEASURES.relayUntouched), input(FULL_REGISTRY_MEASURES.reference));

    for (const impact of ["critical", "serious", "moderate", "minor"]) {
      expect(axeLine(comparison, impact)).toMatchObject({ comparison: "worse", outcome: "not-evaluable", couples: { fixed: [], introduced: [], kept: [] } });
    }
    expect(comparison.introducedDefects.filter((defect) => "name" in defect && defect.name.startsWith("axe/")).map((defect) => ("name" in defect ? defect.name : ""))).toEqual(["axe/critical", "axe/serious", "axe/moderate", "axe/minor"]);
  });

  // Point 7 : règle de #197, point 3.
  it("takes out of the comparison a gravity the legacy could not evaluate", () => {
    const legacy = changing(reference(), axe("serious"), (result) => void ((result as { outcome: string }).outcome = "not-evaluable"));
    const comparison = compareToReference(input(READING_MEASURES.trial), legacy);

    expect(axeLine(comparison, "serious")).toMatchObject({ comparison: "reference-not-evaluable", couples: { fixed: [], introduced: [], kept: [] } });
    expect(comparison.criteria.accessibility.referenceNotEvaluable).toEqual([{ gate: "accessibility", name: "axe/serious" }]);
  });

  // Point 9 (variante) : la partie coupée peut contenir les couples du legacy.
  it("credits no fixed couple when the findings of the candidate are truncated", () => {
    const run = changing(reference(), axe("serious"), (result) => {
      result.findings = [finding("search", "html-has-lang"), finding("sheet", "color-contrast")];
      Object.assign(result, { findingsKept: 2, findingsTotal: 60 });
    });
    const comparison = compareToReference(run, reference());

    expect(axeLine(comparison, "serious")).toMatchObject({
      comparison: "worse",
      couples: { fixed: [], introduced: [{ rule: "color-contrast", screen: "sheet" }], kept: [{ rule: "html-has-lang", screen: "search" }] },
      truncatedFindings: { kept: 2, total: 60 },
    });
  });

  it("refuses a reference whose axe findings are truncated", () => {
    const legacy = changing(reference(), axe("serious"), (result) => void Object.assign(result, { findingsTotal: 60 }));

    expect(() => compareToReference(reference(), legacy)).toThrow("Reference 20261201T232952Z-a841fed-reference-candidate has truncated findings in accessibility axe/serious");
  });

  it("refuses an axe finding without rule or screen", () => {
    const run = changing(reference(), axe("serious"), (result) => void result.findings.push({ screen: "sheet" }));

    expect(() => compareToReference(run, reference())).toThrow("holds a finding without rule and screen in accessibility axe/serious");
  });
});
