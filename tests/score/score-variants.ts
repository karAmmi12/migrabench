// Variantes de vraies mesures pour les tests du score (#115, décision de Karim
// du 02/12 sur #197) : seules les issues, les constats ou les scénarios nommés
// changent. Partagées par les tests des pièges et de la campagne.
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";
import type { GateResult } from "../../gates/result.ts";
import type { ScoreInput } from "../../score/input.ts";
import { readJsonFixture, readMeasure, type RecordedMeasure, variant } from "../real-fixtures.ts";

export interface Input extends ScoreInput {
  measure: RecordedMeasure;
  oracle: JSONReport;
}

export function input(measure: { results: string }): Input {
  return { measure: readMeasure(measure), oracle: readJsonFixture<JSONReport>(`${measure.results}/oracle.json`) };
}

// Variante dont seules les issues et les constats nommés changent.
export function withResults(base: Input, changes: Record<string, Partial<Pick<GateResult, "outcome" | "findings" | "values">>>): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      for (const [key, change] of Object.entries(changes)) {
        const result = copy.gates.find(({ gate, name }) => `${gate} ${name}` === key);
        if (result === undefined) throw new Error(`No result ${key} in the measure`);
        Object.assign(result, change);
      }
    }),
  };
}

// Variante dont un scénario atteint échoue, avec oracle.summary recompté.
export function withFailedScenario(base: Input, title: string): Input {
  const oracle = variant(base.oracle, (copy) => {
    const walk = (suite: JSONReportSuite): boolean =>
      suite.specs.some((spec) => {
        if (spec.title !== title) return false;
        const test = spec.tests[0]!;
        test.status = "unexpected";
        test.results.at(-1)!.status = "failed";
        return true;
      }) || (suite.suites ?? []).some(walk);
    if (!copy.suites.some(walk)) throw new Error(`No scenario ${title} in oracle.json`);
  });
  const measure = variant(base.measure, (copy) => {
    const summary = copy.oracle.summary!;
    summary.passed -= 1;
    summary.failed += 1;
  });
  return { measure, oracle };
}

// Cinq références d'une campagne tirées de vraies mesures (#200) : chacune
// reçoit un identifiant distinct (« <measureId>.r<rang> »), seul champ
// changé, car un profil refuse deux fois la même mesure.
export function campaignOf<T extends ScoreInput>(references: readonly T[]): T[] {
  return references.map((reference, index) => ({
    ...reference,
    measure: variant(reference.measure, (copy) => void (copy.measureId = `${copy.measureId}.r${index + 1}`)),
  }));
}
