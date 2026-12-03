// Entrée du score (spec de l'étape 5, ADR 0011) : ce qu'il lit d'une mesure
// terminée et de son oracle.json, et les contrôles qui la refusent entière
// plutôt que de produire un profil dégradé. Partagée par le profil d'un run
// (score/profile.ts) et les états des pièges (score/traps.ts).
//
// Fonctions pures, sur des measure.json et oracle.json déjà lus.
import type { JSONReport, JSONReportSuite, JSONReportTest } from "@playwright/test/reporter";
import type { GateResult } from "../gates/result.ts";
import { type OracleSummary, REACH_ANNOTATION } from "../oracle/collect.ts";
import type { CandidateUsage } from "../runner/candidate-usage.ts";
import type { Verdict } from "../runner/verdict.ts";
import type { RunCost } from "./cost.ts";
import { type CriteriaTable, filedEntries, resultKey } from "./criteria.ts";

// Erreur du score : une entrée qu'il refuse, jamais un profil dégradé.
export class ScoreError extends Error {
  override name = "ScoreError";
}

// Ce que le score lit de measure.json (runner/measure-record.ts).
export interface ScoreMeasure {
  measureId: string;
  counted: boolean;
  candidate: { path: string };
  environment: Record<string, unknown>;
  oracle: { summary?: OracleSummary };
  // Absent des mesures d'avant l'étape 4.
  gates?: readonly GateResult[];
  candidateUsage?: CandidateUsage;
  verdict: Verdict;
}

// Exécution de CI qui a produit la mesure (`environment.ciRun.runId`), ou
// `undefined` pour une mesure locale.
export function ciRunId(measure: ScoreMeasure): string | undefined {
  const runId = (measure.environment["ciRun"] as { runId?: unknown } | undefined)?.runId;
  return typeof runId === "string" ? runId : undefined;
}

// Un résultat nommé d'une porte.
export interface GateRef {
  gate: string;
  name: string;
}

// Une mesure et son oracle.json, absent si l'oracle n'a pas tourné.
export interface ScoreInput {
  measure: ScoreMeasure;
  oracle?: JSONReport;
  // Coût du run (score/cost.ts, #225), lu hors de la mesure : dans le journal
  // de l'agent et l'historique Git du candidat. N'entre dans aucun verdict.
  cost?: RunCost;
}

export type ScenarioStatus = "passed" | "failed" | "unreached";

// Résultats de portes d'une mesure, par « porte nom ». Une mesure terminée
// porte exactement les résultats de la table, chacun de sa sorte (#197,
// point 7) ; une mesure non terminée peut n'en porter qu'une partie.
export function gateResults(measure: ScoreMeasure, table: CriteriaTable): Map<string, GateResult> {
  const results = new Map<string, GateResult>();
  for (const result of measure.gates ?? []) {
    const key = resultKey(result.gate, result.name);
    if (results.has(key)) throw new ScoreError(`Measure ${measure.measureId} holds result ${key} twice`);
    results.set(key, result);
  }
  const filed = filedEntries(table);
  const missing = filed.filter(([key]) => !results.has(key)).map(([key]) => key);
  if (missing.length > 0) throw new ScoreError(`Measure ${measure.measureId} lacks results of the criteria table: ${missing.join(", ")}`);
  const known = new Set(filed.map(([key]) => key));
  const extra = [...results.keys()].filter((key) => !known.has(key));
  if (extra.length > 0) throw new ScoreError(`Measure ${measure.measureId} holds results outside the criteria table: ${extra.join(", ")}`);
  const wrongKind = filed.filter(([key, { kind }]) => results.get(key)?.kind !== kind).map(([key]) => key);
  if (wrongKind.length > 0) throw new ScoreError(`Measure ${measure.measureId} holds results of another kind than the criteria table: ${wrongKind.join(", ")}`);
  return results;
}

export interface ScenarioResult {
  status: ScenarioStatus;
  errors: string[];
}

// Statut de chaque scénario d'oracle.json, par son chemin de titres. Même
// règle que oracle/collect.ts (`statusOf`), qui ne l'exporte pas : le score ne
// touche pas à oracle/, dont tout changement relance le job « Mesures »
// (scripts/ci-scope.ts). Le recompte doit redonner `oracle.summary` de la
// mesure, sinon le score refuse : les deux règles ne peuvent pas diverger
// sans erreur.
export function scenarioStatuses({ measure, oracle }: ScoreInput): Map<string, ScenarioResult> {
  if (oracle === undefined) throw new ScoreError(`Measure ${measure.measureId} has no oracle.json`);
  const statuses = new Map<string, ScenarioResult>();
  for (const { id, test } of oracleTests(oracle)) {
    if (statuses.has(id)) throw new ScoreError(`oracle.json of ${measure.measureId} holds scenario ${id} twice`);
    statuses.set(id, scenarioResult(test, id, measure.measureId));
  }

  const summary = measure.oracle.summary;
  const count = (status: ScenarioStatus) => [...statuses.values()].filter((entry) => entry.status === status).length;
  if (summary === undefined || summary.scenarios !== statuses.size || summary.passed !== count("passed") || summary.failed !== count("failed") || summary.unreached !== count("unreached")) {
    throw new ScoreError(`oracle.json of ${measure.measureId} does not add up to oracle.summary of its measure`);
  }
  return statuses;
}

// Chaque test d'oracle.json avec son identifiant : son chemin de titres,
// fichier compris (`remise.spec.ts › receipt-agent`). Seule construction de
// l'identifiant d'un scénario dans le score et ses tests.
export function oracleTests(oracle: JSONReport): { id: string; test: JSONReportTest }[] {
  const tests: { id: string; test: JSONReportTest }[] = [];
  const walk = (suite: JSONReportSuite, titles: string[]) => {
    const path = suite.title === "" ? titles : [...titles, suite.title];
    for (const spec of suite.specs) for (const test of spec.tests) tests.push({ id: [...path, spec.title].join(" › "), test });
    for (const child of suite.suites ?? []) walk(child, path);
  };
  for (const suite of oracle.suites) walk(suite, []);
  return tests;
}

// Aucune relance (retries: 0) : le dernier résultat est le seul.
// Un scénario `flaky` (réussi après une relance) est donc une erreur du
// score (#197, point 4).
function scenarioResult(test: JSONReportTest, id: string, measureId: string): ScenarioResult {
  if (test.status === "flaky") throw new ScoreError(`Scenario ${id} of ${measureId} is flaky, which retries: 0 rules out`);
  const last = test.results.at(-1);
  if (last === undefined) throw new ScoreError(`Scenario ${id} of ${measureId} has no result`);
  const errors = last.errors.flatMap(({ message }) => (message === undefined ? [] : [message]));
  if (last.status === "passed" && test.status === "expected") return { status: "passed", errors };
  const reached = [...test.annotations, ...last.annotations].some(({ type }) => type === REACH_ANNOTATION);
  return { status: reached ? "failed" : "unreached", errors };
}
