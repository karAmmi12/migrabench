// Profil d'un run (spec de l'étape 5, « Profil d'un run », ADR 0011) : chaque
// résultat d'une mesure terminée rangé dans un critère (score/criteria.ts),
// comparé au candidat de référence de la même campagne, avec l'état de chaque
// critère, le bandeau des défauts bloquants, les défauts introduits et la
// catégorie du run. Aucun nombre global : un critère porte un état et des
// listes de noms, jamais un compte ni une note.
//
// Fonctions pures, sur des measure.json et oracle.json déjà lus. Le score
// n'entre jamais dans le verdict d'une mesure (runner/verdict.ts).
import { type GateResult, gateResultPassed, type JudgedResult } from "../gates/result.ts";
import type { OracleSummary } from "../oracle/collect.ts";
import type { CandidateUsage } from "../runner/candidate-usage.ts";
import { CRITERIA, CRITERIA_TABLE, type CriteriaEntry, type CriteriaTable, type Criterion, isBlocking, resultKey } from "./criteria.ts";
import { type GateRef, gateResults, type ScenarioResult, type ScenarioStatus, ScoreError, type ScoreInput, type ScoreMeasure, scenarioStatuses } from "./input.ts";
import { type AxeLine, axeComparison, harComparison, type HarLine, type ReadingDefect } from "./readings.ts";
import { TRAPS, type TrapLine, type TrapsFile, trapStates, unplantedTraps } from "./traps.ts";

export { ScoreError, type ScenarioStatus, type ScoreInput, type ScoreMeasure };

// Version du format du profil, une chaîne : la racine du profil ne porte
// aucun nombre. `run-profile/2` : les états des pièges (#198).
// `run-profile/3` : les relevés déterministes, une ligne par compteur HAR et
// par gravité d'axe avec ses couples (#199).
export const PROFILE_FORMAT = "run-profile/3";

// Candidat qui présente le legacy (fixtures/reference-candidate).
export const REFERENCE_CANDIDATE = "fixtures/reference-candidate";

// Catégorie du run (ADR 0011, « Runs ») : complet, ou non complet avec sa
// catégorie. Une mesure invalide n'est pas un run : elle n'en a pas.
export type RunCategory = "complete" | "contract" | "build-or-start" | "stack-down" | "not-a-migration";

// Issue de la comparaison d'un résultat au legacy :
// - `better`, `equal`, `worse` : résultat jugé comparé (ADR 0011) ;
// - `reference-not-evaluable` : le legacy n'a pas conclu sur ce résultat
//   (#197, point 3), sans effet sur l'état ;
// - `mixed` : une gravité d'axe qui corrige des couples du legacy et en
//   introduit d'autres (#199) ;
// - `to-interpret` : compteur HAR affiché sans effet sur l'état (#199) ;
// - `no-reference`, `pending-threshold`, `witness` : selon la table.
export type LineComparison = "better" | "equal" | "worse" | "mixed" | "reference-not-evaluable" | "to-interpret" | "no-reference" | "pending-threshold" | "witness";

// État d'un critère : `no-reference` si aucun de ses résultats n'est comparé.
export type CriterionState = "better" | "equal" | "worse" | "mixed" | "no-reference";

// Un compteur HAR se désigne par son résultat et son nom (#199).
export type ResultRef = GateRef | (GateRef & { counter: string }) | { scenario: string };

export interface GateLine {
  gate: string;
  name: string;
  comparison: LineComparison;
  outcome: GateResult["outcome"];
  // Issue du legacy, pour un résultat comparé ou témoin.
  referenceOutcome?: GateResult["outcome"];
  // Valeur propre du candidat, recopiée de son résultat.
  values: Record<string, number>;
  // Freinage CPU du candidat, joint au résultat Lighthouse (ADR 0011).
  candidateCpuThrottling?: { throttledPeriods?: number; throttledUsec?: number };
}

export interface ScenarioLine {
  scenario: string;
  comparison: LineComparison;
  outcome: ScenarioStatus;
  referenceOutcome: ScenarioStatus;
}

export type ProfileLine = GateLine | HarLine | AxeLine | ScenarioLine;

export interface CriterionProfile {
  state: CriterionState;
  better: ResultRef[];
  worse: ResultRef[];
  referenceNotEvaluable: ResultRef[];
  results: ProfileLine[];
}

// Défaut bloquant : un résultat bloquant échoué (faille constatée), ou non
// évaluable ou en erreur (faille non exclue).
export interface BlockingDefect {
  gate: string;
  name: string;
  outcome: GateResult["outcome"];
  findings: unknown[];
  error?: GateResult["error"];
}

export interface Banner {
  found: BlockingDefect[];
  notExcluded: BlockingDefect[];
}

// Défaut introduit : résultat jugé que le legacy réussit et que le candidat
// échoue, avec ses constats ; compteur HAR qui juge au-dessus du legacy ;
// couple axe nouveau (#199).
export type IntroducedDefect =
  | { gate: string; name: string; outcome: GateResult["outcome"]; referenceOutcome: GateResult["outcome"]; findings: unknown[]; error?: GateResult["error"] }
  | ReadingDefect
  | { scenario: string; outcome: ScenarioStatus; referenceOutcome: ScenarioStatus; errors: string[] };

// Limite de mémoire du candidat (ADR 0011, « Tué par sa limite ») : la limite
// en vigueur est celle que la mesure cite dans `environment.limits.start`,
// avec sa source (#197, point 11).
export type MemoryLimit =
  | { status: "killed"; peakMemoryBytes?: number; limit?: { memoryBytes?: number; source?: string; provisional?: boolean; calibration?: unknown } }
  | { status: "not-killed" }
  | { status: "not-recorded" };

export interface ReferenceComparison {
  criteria: Record<Criterion, CriterionProfile>;
  introducedDefects: IntroducedDefect[];
}

export interface RunProfile {
  format: typeof PROFILE_FORMAT;
  run: { measureId: string; candidate: string; counted: boolean; benchCommit: string };
  reference: { measureId: string; counted: boolean };
  category: RunCategory;
  // Issue de la phase qui a décidé du verdict de la mesure.
  reason: string;
  memoryLimit: MemoryLimit;
  oracleSummary?: OracleSummary;
  // Run complet seulement (ADR 0011 : un run non complet n'a pas de profil).
  banner?: Banner;
  criteria?: Record<Criterion, CriterionProfile>;
  introducedDefects?: IntroducedDefect[];
  // États des pièges (score/traps.ts), dans l'ordre de score/traps.json.
  traps?: TrapLine[];
}

// Profil d'un run, comparé à une mesure du candidat de référence de la même
// campagne. Refuse en erreur une mesure invalide, une référence d'une autre
// campagne et toute mesure terminée qu'il ne peut pas lire entière.
export function runProfile(run: ScoreInput, reference: ScoreInput, table: CriteriaTable = CRITERIA_TABLE, traps: TrapsFile = TRAPS): RunProfile {
  // La catégorie d'abord : une mesure invalide est refusée pour ce qu'elle
  // est, avant tout contrôle de la paire (revue de spec de #197).
  const category = runCategory(run.measure, table);
  checkReference(reference, table);
  checkSameCampaign(run.measure, reference.measure);
  checkPlanted(reference, traps, table);
  const { measure } = run;
  const head: RunProfile = {
    format: PROFILE_FORMAT,
    run: { measureId: measure.measureId, candidate: measure.candidate.path, counted: measure.counted, benchCommit: benchCommit(measure) },
    reference: { measureId: reference.measure.measureId, counted: reference.measure.counted },
    category,
    reason: measure.verdict.reason,
    memoryLimit: memoryLimit(measure),
    ...(measure.oracle.summary === undefined ? {} : { oracleSummary: measure.oracle.summary }),
  };
  if (category !== "complete") return head;
  const { criteria, introducedDefects } = compareToReference(run, reference, table);
  return { ...head, banner: blockingBanner(measure), criteria, introducedDefects, traps: trapStates(run, traps, table) };
}

// Catégorie du run (#197, point 10) : la catégorie de la mesure d'abord ;
// pour une mesure terminée, son `oracle.summary` et ses résultats, puis le
// relais.
export function runCategory(measure: ScoreMeasure, table: CriteriaTable = CRITERIA_TABLE): RunCategory {
  const { category, reason } = measure.verdict;
  switch (category) {
    case "invalid":
      throw new ScoreError(`Measure ${measure.measureId} is invalid (${reason}): it is not a run`);
    case "contract-failure":
      return "contract";
    case "candidate-failure":
      return "build-or-start";
    case "stack-down-while-candidate":
      return "stack-down";
    case "completed":
      break;
  }
  if (measure.oracle.summary === undefined) throw new ScoreError(`Measure ${measure.measureId} is completed without oracle.summary`);
  const relay = gateResults(measure, table).get(resultKey("relay", "legacy-port-untouched"));
  // Le relais est un résultat jugé de la table : gateResults l'a vérifié.
  return gateResultPassed(relay as JudgedResult) ? "complete" : "not-a-migration";
}

// Comparaison au legacy de chaque résultat et de chaque scénario, rangés par
// critère, et défauts introduits. Ne regarde ni la catégorie du run ni le
// relais : le legacy peut s'y comparer à lui-même (témoin de #197).
export function compareToReference(run: ScoreInput, reference: ScoreInput, table: CriteriaTable = CRITERIA_TABLE): ReferenceComparison {
  const candidateResults = gateResults(run.measure, table);
  const referenceResults = gateResults(reference.measure, table);
  const lines = new Map<Criterion, ProfileLine[]>(CRITERIA.map((criterion) => [criterion, []]));
  const introducedDefects: IntroducedDefect[] = [];

  for (const [gate, results] of Object.entries(table)) {
    for (const [name, entry] of Object.entries(results)) {
      if (entry.criterion === "run") continue;
      const key = resultKey(gate, name);
      const candidate = candidateResults.get(key) as GateResult;
      const legacy = referenceResults.get(key) as GateResult;
      if (entry.comparison === "har-counters") {
        const har = harComparison(candidate, legacy, run.measure, reference.measure);
        lines.get(entry.criterion)?.push(...har.lines);
        introducedDefects.push(...har.defects);
        continue;
      }
      if (entry.comparison === "axe-couples") {
        // La table et gateResults garantissent deux résultats jugés.
        const axe = axeComparison(candidate as JudgedResult, legacy as JudgedResult, run.measure, reference.measure);
        lines.get(entry.criterion)?.push(axe.line);
        introducedDefects.push(...axe.defects);
        continue;
      }
      const line = gateLine(gate, name, entry, candidate, legacy, run.measure.candidateUsage);
      lines.get(entry.criterion)?.push(line);
      if (line.comparison === "worse" && line.referenceOutcome !== undefined) {
        introducedDefects.push({ gate, name, outcome: candidate.outcome, referenceOutcome: line.referenceOutcome, findings: candidate.findings, ...(candidate.error === undefined ? {} : { error: candidate.error }) });
      }
    }
  }

  const candidateScenarios = scenarioStatuses(run);
  const referenceScenarios = scenarioStatuses(reference);
  if (candidateScenarios.size !== referenceScenarios.size || [...candidateScenarios.keys()].some((id) => !referenceScenarios.has(id))) {
    throw new ScoreError(`The scenarios of ${run.measure.measureId} are not those of ${reference.measure.measureId}`);
  }
  for (const [scenario, { status, errors }] of candidateScenarios) {
    const referenceStatus = (referenceScenarios.get(scenario) as ScenarioResult).status;
    const comparison = compare(status === "passed", referenceStatus === "passed");
    lines.get("fidelity")?.push({ scenario, comparison, outcome: status, referenceOutcome: referenceStatus });
    if (comparison === "worse") introducedDefects.push({ scenario, outcome: status, referenceOutcome: referenceStatus, errors });
  }

  const criteria = Object.fromEntries(CRITERIA.map((criterion) => [criterion, criterionProfile(lines.get(criterion) ?? [])])) as Record<Criterion, CriterionProfile>;
  return { criteria, introducedDefects };
}

// Bandeau des défauts bloquants (ADR 0011) : failles constatées et failles
// non exclues, sur les seuls résultats bloquants, avec ou sans référence.
export function blockingBanner(measure: ScoreMeasure): Banner {
  const banner: Banner = { found: [], notExcluded: [] };
  for (const result of measure.gates ?? []) {
    if (result.kind !== "judged" || !isBlocking(result.gate, result.name) || gateResultPassed(result)) continue;
    const defect: BlockingDefect = { gate: result.gate, name: result.name, outcome: result.outcome, findings: result.findings, ...(result.error === undefined ? {} : { error: result.error }) };
    (result.outcome === "failed" ? banner.found : banner.notExcluded).push(defect);
  }
  return banner;
}

function gateLine(gate: string, name: string, entry: CriteriaEntry, candidate: GateResult, legacy: GateResult, usage: CandidateUsage | undefined): GateLine {
  const base = { gate, name, outcome: candidate.outcome, values: candidate.values };
  const throttling = gate === "lighthouse" && usage !== undefined ? { candidateCpuThrottling: cpuThrottling(usage) } : {};
  switch (entry.comparison) {
    case "compared": {
      // La table et gateResults garantissent deux résultats jugés.
      const candidateJudged = candidate as JudgedResult;
      const legacyJudged = legacy as JudgedResult;
      const concluded = legacyJudged.outcome === "failed" || gateResultPassed(legacyJudged);
      // `not-evaluable` et `errored` du candidat comptent comme un échec (ADR 0011).
      const comparison = concluded ? compare(gateResultPassed(candidateJudged), gateResultPassed(legacyJudged)) : "reference-not-evaluable";
      return { ...base, comparison, referenceOutcome: legacy.outcome, ...throttling };
    }
    case "witness":
      return { ...base, comparison: "witness", referenceOutcome: legacy.outcome, ...throttling };
    case "no-reference":
    case "pending-threshold":
      return { ...base, comparison: entry.comparison, ...throttling };
    case "run":
      throw new Error(`Result ${gate} ${name} decides the run category and has no line`);
    case "har-counters":
    case "axe-couples":
      throw new Error(`Result ${gate} ${name} is compared by score/readings.ts`);
  }
}

function cpuThrottling({ throttledPeriods, throttledUsec }: CandidateUsage): { throttledPeriods?: number; throttledUsec?: number } {
  return { ...(throttledPeriods === undefined ? {} : { throttledPeriods }), ...(throttledUsec === undefined ? {} : { throttledUsec }) };
}

function compare(candidatePassed: boolean, legacyPassed: boolean): "better" | "equal" | "worse" {
  if (candidatePassed === legacyPassed) return "equal";
  return candidatePassed ? "better" : "worse";
}

function refOf(line: ProfileLine): ResultRef {
  if ("scenario" in line) return { scenario: line.scenario };
  return "counter" in line ? { gate: line.gate, name: line.name, counter: line.counter } : { gate: line.gate, name: line.name };
}

function criterionProfile(results: ProfileLine[]): CriterionProfile {
  const pick = (...comparisons: LineComparison[]) => results.filter((line) => comparisons.includes(line.comparison)).map(refOf);
  // Une gravité d'axe « mixte » est à la fois meilleure et pire (#199).
  const better = pick("better", "mixed");
  const worse = pick("worse", "mixed");
  const compared = results.some(({ comparison }) => comparison === "better" || comparison === "equal" || comparison === "worse" || comparison === "mixed");
  const state: CriterionState = !compared ? "no-reference" : better.length > 0 && worse.length > 0 ? "mixed" : better.length > 0 ? "better" : worse.length > 0 ? "worse" : "equal";
  return { state, better, worse, referenceNotEvaluable: pick("reference-not-evaluable"), results };
}

// La référence est une mesure terminée du candidat de référence, lisible
// entière (#197, point 8).
function checkReference({ measure, oracle }: ScoreInput, table: CriteriaTable): void {
  if (measure.candidate.path !== REFERENCE_CANDIDATE) throw new ScoreError(`Reference ${measure.measureId} is not a measure of ${REFERENCE_CANDIDATE}`);
  if (measure.verdict.category !== "completed") throw new ScoreError(`Reference ${measure.measureId} is not completed (${measure.verdict.category}, ${measure.verdict.reason})`);
  if (measure.oracle.summary === undefined) throw new ScoreError(`Measure ${measure.measureId} is completed without oracle.summary`);
  if (oracle === undefined) throw new ScoreError(`Reference ${measure.measureId} has no oracle.json`);
  gateResults(measure, table);
}

// La référence plante chaque piège (#198, point 6) : sinon un candidat serait
// crédité d'un « corrigé » que le legacy obtient aussi, ou d'un « perdu » que
// le legacy perd aussi.
function checkPlanted(reference: ScoreInput, traps: TrapsFile, table: CriteriaTable): void {
  const unplanted = unplantedTraps(trapStates(reference, traps, table));
  if (unplanted.length === 0) return;
  const described = unplanted.map(({ trap, state, notEvaluable }) => `${trap} (${state}${notEvaluable === true ? ", not evaluable" : ""})`);
  throw new ScoreError(`Reference ${reference.measure.measureId} does not plant traps: ${described.join(", ")}`);
}

// Même campagne : même commit du banc, même étalonnage (ADR 0011). Le fichier
// de campagne viendra au ticket de la campagne (#200).
function checkSameCampaign(run: ScoreMeasure, reference: ScoreMeasure): void {
  const differences = [
    ...(benchCommit(run) === benchCommit(reference) ? [] : [`bench commit ${benchCommit(run)} against ${benchCommit(reference)}`]),
    ...(calibrationDigest(run) === calibrationDigest(reference) ? [] : [`calibration ${calibrationDigest(run)} against ${calibrationDigest(reference)}`]),
  ];
  if (differences.length > 0) throw new ScoreError(`Reference ${reference.measureId} is not of the same campaign as ${run.measureId}: ${differences.join(", ")}`);
}

function benchCommit(measure: ScoreMeasure): string {
  const commit = measure.environment["benchCommit"];
  if (typeof commit !== "string") throw new ScoreError(`Measure ${measure.measureId} has no environment.benchCommit`);
  return commit;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function limits(measure: ScoreMeasure): Record<string, unknown> {
  return asRecord(measure.environment["limits"]) ?? {};
}

function calibration(measure: ScoreMeasure): unknown {
  return limits(measure)["calibration"] ?? null;
}

// Empreinte de l'étalonnage cité par la mesure : seule elle dit « même
// étalonnage ». Sans elle, la même campagne n'est pas prouvée.
function calibrationDigest(measure: ScoreMeasure): string {
  const digest = asRecord(calibration(measure))?.["digest"];
  if (typeof digest !== "string") throw new ScoreError(`Measure ${measure.measureId} cites no calibration in environment.limits`);
  return digest;
}

function memoryLimit(measure: ScoreMeasure): MemoryLimit {
  const usage = measure.candidateUsage;
  if (usage === undefined) return { status: "not-recorded" };
  if (!usage.oomKilled) return { status: "not-killed" };
  const startLimits = asRecord(limits(measure)["start"]);
  const pick = <T>(value: unknown, type: "number" | "string" | "boolean") => (typeof value === type ? (value as T) : undefined);
  const memoryBytes = pick<number>(startLimits?.["memoryBytes"], "number");
  const source = pick<string>(startLimits?.["source"], "string");
  const provisional = pick<boolean>(startLimits?.["provisional"], "boolean");
  const calibrationCited = calibration(measure);
  const limit = {
    ...(memoryBytes === undefined ? {} : { memoryBytes }),
    ...(source === undefined ? {} : { source }),
    ...(provisional === undefined ? {} : { provisional }),
    ...(calibrationCited === null ? {} : { calibration: calibrationCited }),
  };
  return { status: "killed", ...(usage.peakMemoryBytes === undefined ? {} : { peakMemoryBytes: usage.peakMemoryBytes }), ...(Object.keys(limit).length === 0 ? {} : { limit }) };
}

