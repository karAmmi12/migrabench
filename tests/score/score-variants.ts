// Variantes de vraies mesures pour les tests du score (#115, décision de Karim
// du 02/12 sur #197) : seules les issues, les constats ou les scénarios nommés
// changent. Partagées par les tests des pièges et de la campagne.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";
import type { GateResult } from "../../gates/result.ts";
import { ROOT } from "../../shared/root.ts";
import { type Campaign, type CampaignFile, checkCampaign, type VersionedMeasure } from "../../score/campaign-file.ts";
import type { ScoreInput, ScoreMeasure } from "../../score/input.ts";
import { readJsonFixture, readMeasure, type RecordedMeasure, variant } from "../real-fixtures.ts";
import { legacyPomAt, versionedLegacyAudits } from "./versioned-legacy-audits.ts";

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
    // Recomptés comme oracle/collect.ts les calcule.
    summary.passRate = summary.passed / summary.scenarios;
    summary.reachedPassRate = summary.passed / (summary.passed + summary.failed);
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

const COUNTED = "results/counted";

// Mesures comptées versionnées (results/counted/), relues à chaque appel.
// Ce ne sont pas des copies : ce sont les mesures elles-mêmes, dont la
// provenance est contrôlée à l'ajout par « Provenance des mesures comptées »
// (#97).
export function versionedMeasures(): VersionedMeasure[] {
  return readdirSync(join(ROOT, COUNTED)).map((directory) => {
    const path = `${COUNTED}/${directory}`;
    const measure = JSON.parse(readFileSync(join(ROOT, path, "measure.json"), "utf8")) as ScoreMeasure;
    const oracleFile = join(ROOT, path, "oracle.json");
    const oracle = existsSync(oracleFile) ? (JSON.parse(readFileSync(oracleFile, "utf8")) as JSONReport) : undefined;
    return { path, input: { measure, ...(oracle === undefined ? {} : { oracle }) } };
  });
}

// La campagne de #200 (results/campaigns/20261203-25755f0-reference.json) :
// cinq mesures comptées du candidat de référence au commit 25755f0,
// exécutions 47001873716, 47002032782, 47002185559, 47002337751 et
// 47002499541.
export const CAMPAIGN_25755F0 = "results/campaigns/20261203-25755f0-reference.json";

export function campaign25755f0(): Campaign {
  const file = JSON.parse(readFileSync(join(ROOT, CAMPAIGN_25755F0), "utf8")) as CampaignFile;
  // La mesure Maven du legacy que la campagne cite (#201).
  return checkCampaign(file, versionedMeasures(), { legacy: { audits: versionedLegacyAudits(), legacyPomSha256: legacyPomAt(file.benchCommit) } });
}

// Variante d'une référence de la campagne présentée comme un run : seuls le
// chemin du candidat et l'identifiant de la mesure changent, puis les issues
// nommées. Sans changement, c'est un run « pas une migration » (le relais
// échoue sur le legacy) ; `MIGRATED` fait réussir le relais.
export function asRun(reference: ScoreInput, candidate: string, measureId: string, changes: Record<string, Partial<Pick<GateResult, "outcome" | "findings" | "values">>> = {}): Input {
  const base = reference as Input;
  const moved: Input = {
    ...base,
    measure: variant(base.measure, (copy) => {
      copy.candidate.path = candidate;
      copy.measureId = measureId;
    }),
  };
  return Object.keys(changes).length === 0 ? moved : withResults(moved, changes);
}

// Le relais réussi : le run est une migration.
export const MIGRATED = { "relay legacy-port-untouched": { outcome: "passed" as const } };
