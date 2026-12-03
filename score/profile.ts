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
import { type RunCost, UNREAD_COST } from "./cost.ts";
import { CRITERIA, CRITERIA_TABLE, type CriteriaEntry, type CriteriaTable, type Criterion, filedEntries, isBlocking, resultKey } from "./criteria.ts";
import { type GateRef, gateResults, type ScenarioResult, type ScenarioStatus, ScoreError, type ScoreInput, type ScoreMeasure, scenarioStatuses } from "./input.ts";
import { CAMPAIGN_REFERENCES, type CampaignReadings, campaignReadings, LIGHTHOUSE, lighthousePositions, type MetricPosition } from "./campaign.ts";
import { type AuditDetail, auditComparison } from "./audit-comparison.ts";
import type { LegacyAudit } from "./legacy-audit.ts";
import { type AxeLine, axeComparison, axeSeverityUnstable, harComparison, type HarLine, type ReadingDefect } from "./readings.ts";
import { TRAPS, type TrapLine, type TrapsFile, trapStates, unplantedTraps } from "./traps.ts";

export { ScoreError, type ScenarioStatus, type ScoreInput, type ScoreMeasure };

// Version du format du profil, une chaîne : la racine du profil ne porte
// aucun nombre. `run-profile/2` : les états des pièges (#198).
// `run-profile/3` : les relevés déterministes, une ligne par compteur HAR et
// par gravité d'axe avec ses couples (#199). `run-profile/4` : les cinq
// références d'une campagne, `reference-unstable` et les couples d'axe
// instables (#200). `run-profile/5` : les lignes d'audit comparées à la mesure
// Maven du legacy (#201). `run-profile/6` : le coût du run (#225).
export const PROFILE_FORMAT = "run-profile/6";

// Candidat qui présente le legacy (fixtures/reference-candidate).
export const REFERENCE_CANDIDATE = "fixtures/reference-candidate";

// Catégorie du run (ADR 0011, « Runs ») : complet, ou non complet avec sa
// catégorie. Une mesure invalide n'est pas un run : elle n'en a pas.
export type RunCategory = "complete" | "contract" | "build-or-start" | "stack-down" | "not-a-migration";

// Issue de la comparaison d'un résultat au legacy :
// - `better`, `equal`, `worse` : résultat jugé comparé (ADR 0011) ;
// - `reference-not-evaluable` : le legacy n'a pas conclu sur ce résultat
//   (#197, point 3), sans effet sur l'état ;
// - `reference-unstable` : les références de la campagne divergent sur ce
//   résultat ou ce scénario (#200, point C3), sans effet sur l'état ;
// - `mixed` : une gravité d'axe qui corrige des couples du legacy et en
//   introduit d'autres (#199) ;
// - `to-interpret` : compteur HAR affiché sans effet sur l'état (#199) ;
// - `noisy` : relevé bruité, avec sa position face à l'intervalle des
//   références, sans effet sur l'état (#200, point D3) ;
// - `no-reference`, `witness` : selon la table.
export type LineComparison = "better" | "equal" | "worse" | "mixed" | "reference-not-evaluable" | "reference-unstable" | "to-interpret" | "no-reference" | "noisy" | "witness";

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
  // Issues des références, quand elles divergent (#200, point C3).
  referenceOutcomes?: GateResult["outcome"][];
  // Valeur propre du candidat, recopiée de son résultat.
  values: Record<string, number>;
  // Relevé bruité : intervalle des références et position de la valeur du
  // run, par métrique, affichés seulement (#200, point D3).
  referenceIntervals?: Record<string, MetricPosition>;
  // Freinage CPU du candidat, joint au résultat Lighthouse (ADR 0011).
  candidateCpuThrottling?: { throttledPeriods?: number; throttledUsec?: number };
}

// Résultat d'audit comparé à la mesure Maven du legacy (#201).
export interface AuditLine extends GateLine {
  audit: AuditDetail;
}

export interface ScenarioLine {
  scenario: string;
  comparison: LineComparison;
  outcome: ScenarioStatus;
  // Absent quand les références divergent : `referenceOutcomes` (#200, C3).
  referenceOutcome?: ScenarioStatus;
  referenceOutcomes?: ScenarioStatus[];
}

export type ProfileLine = GateLine | AuditLine | HarLine | AxeLine | ScenarioLine;

export interface CriterionProfile {
  state: CriterionState;
  better: ResultRef[];
  worse: ResultRef[];
  referenceNotEvaluable: ResultRef[];
  referenceUnstable: ResultRef[];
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
// couple axe nouveau (#199). Un résultat entier est un `ResultDefect`.
export type IntroducedDefect =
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
  // Les références de la campagne (cinq pour une campagne, #200).
  // `legacyAudit` : la mesure Maven du legacy à laquelle l'audit se compare,
  // absente quand il est sans référence (#201).
  reference: { measureIds: string[]; counted: boolean; legacyAudit?: { measureId: string; databaseDate: string; databaseSha256: string } };
  category: RunCategory;
  // Issue de la phase qui a décidé du verdict de la mesure.
  reason: string;
  memoryLimit: MemoryLimit;
  oracleSummary?: OracleSummary;
  // Critère « coût » (#225) : de tout run, complet ou non, sans référence
  // (ADR 0011), avec sa valeur propre.
  cost: RunCost;
  // Run complet seulement (ADR 0011 : un run non complet n'a pas de profil).
  banner?: Banner;
  criteria?: Record<Criterion, CriterionProfile>;
  introducedDefects?: IntroducedDefect[];
  // États des pièges (score/traps.ts), dans l'ordre de score/traps.json.
  traps?: TrapLine[];
}

// Une référence, ou les références d'une campagne (#200).
export type References = ScoreInput | readonly ScoreInput[];

function referenceList(references: References): readonly ScoreInput[] {
  const list = "measure" in references ? [references] : references;
  if (list.length === 0) throw new ScoreError("A profile needs at least one reference measure");
  return list;
}

// Profil d'un run, comparé aux mesures du candidat de référence de la même
// campagne. Refuse en erreur une mesure invalide, une référence d'une autre
// campagne et toute mesure terminée qu'il ne peut pas lire entière. Chaque
// référence est contrôlée (#200, point A3). Les références sont les cinq
// d'une campagne (points A2, A5) : moins, ce serait choisir sa référence ;
// cinq mesures distinctes ; le fichier de campagne (score/campaign-file.ts)
// garantit qu'il n'y en a pas d'autres à ce commit. `legacyAudit` : la mesure
// Maven du legacy que cite la campagne, déjà contrôlée (#201).
export function runProfile(run: ScoreInput, references: References, table: CriteriaTable = CRITERIA_TABLE, traps: TrapsFile = TRAPS, legacyAudit?: LegacyAudit): RunProfile {
  // La catégorie d'abord : une mesure invalide est refusée pour ce qu'elle
  // est, avant tout contrôle de la paire (revue de spec de #197).
  const category = runCategory(run.measure, table);
  const list = referenceList(references);
  if (list.length !== CAMPAIGN_REFERENCES) throw new ScoreError(`A run profile is given ${list.length} reference measures, where a campaign has ${CAMPAIGN_REFERENCES}`);
  const twice = list.map(({ measure: entry }) => entry.measureId).find((id, index, ids) => ids.indexOf(id) !== index);
  if (twice !== undefined) throw new ScoreError(`A run profile holds reference ${twice} twice: the five references of a campaign are five measures`);
  checkEachReference(list, table, traps);
  for (const reference of list) checkSameCampaign(run.measure, reference.measure);
  const { measure } = run;
  const head: RunProfile = {
    format: PROFILE_FORMAT,
    run: { measureId: measure.measureId, candidate: measure.candidate.path, counted: measure.counted, benchCommit: benchCommit(measure) },
    reference: {
      measureIds: list.map(({ measure: entry }) => entry.measureId),
      counted: list.every(({ measure: entry }) => entry.counted),
      ...(legacyAudit === undefined ? {} : { legacyAudit: { measureId: legacyAudit.measureId, databaseDate: legacyAudit.database.date, databaseSha256: legacyAudit.database.sha256 } }),
    },
    category,
    reason: measure.verdict.reason,
    memoryLimit: memoryLimit(measure),
    cost: run.cost ?? UNREAD_COST,
    ...(measure.oracle.summary === undefined ? {} : { oracleSummary: measure.oracle.summary }),
  };
  if (category !== "complete") return head;
  const { criteria, introducedDefects } = compareToReference(run, list, table, legacyAudit);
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
// relais : le legacy peut s'y comparer à lui-même (témoin de #197). Avec
// plusieurs références, un résultat ou un scénario sur lequel elles
// divergent est `reference-unstable` (#200, point C3).
export function compareToReference(run: ScoreInput, references: References, table: CriteriaTable = CRITERIA_TABLE, legacyAudit?: LegacyAudit): ReferenceComparison {
  const list = referenceList(references);
  const candidateResults = gateResults(run.measure, table);
  const referenceResults = list.map(({ measure }) => gateResults(measure, table));
  const referenceMeasures = list.map(({ measure }) => measure);
  const severities = filedEntries(table).filter(([, { comparison }]) => comparison === "axe-couples").map(([key]) => referenceResults.map((results) => results.get(key) as JudgedResult));
  const severityUnstable = axeSeverityUnstable(severities, referenceMeasures);
  // Lus seulement si la table a un relevé bruité.
  let readings: CampaignReadings | undefined;
  const lines = new Map<Criterion, ProfileLine[]>(CRITERIA.map((criterion) => [criterion, []]));
  const introducedDefects: IntroducedDefect[] = [];

  for (const [gate, results] of Object.entries(table)) {
    for (const [name, entry] of Object.entries(results)) {
      if (entry.criterion === "run") continue;
      const key = resultKey(gate, name);
      const candidate = candidateResults.get(key) as GateResult;
      const legacies = referenceResults.map((results) => results.get(key) as GateResult);
      const legacy = legacies[0] as GateResult;
      if (entry.comparison === "har-counters") {
        const har = harComparison(candidate, legacies, run.measure, referenceMeasures);
        lines.get(entry.criterion)?.push(...har.lines);
        introducedDefects.push(...har.defects);
        continue;
      }
      if (entry.comparison === "axe-couples") {
        // La table et gateResults garantissent deux résultats jugés.
        const axe = axeComparison(candidate as JudgedResult, legacies as JudgedResult[], run.measure, referenceMeasures, severityUnstable);
        lines.get(entry.criterion)?.push(axe.line);
        introducedDefects.push(...axe.defects);
        continue;
      }
      // Réussi, échoué ou non conclu : une seule de ces issues dans toutes les
      // références, sinon l'ordre des références déciderait (#200, C3).
      if (entry.comparison === "compared" && new Set(legacies.map((result) => issueOf(result as JudgedResult))).size > 1) {
        lines.get(entry.criterion)?.push({ gate, name, comparison: "reference-unstable", outcome: candidate.outcome, referenceOutcomes: legacies.map(({ outcome }) => outcome), values: candidate.values });
        continue;
      }
      if (entry.comparison === "noisy") {
        readings ??= campaignReadings(list, undefined, table);
        lines.get(entry.criterion)?.push(noisyLine(gate, name, candidate, run, readings));
        continue;
      }
      if (entry.comparison === "legacy-audit" && legacyAudit !== undefined) {
        // La table et gateResults garantissent un résultat jugé.
        const { comparison, referenceOutcome, audit } = auditComparison(candidate as JudgedResult, run.measure, legacyAudit);
        const line: AuditLine = { gate, name, comparison, outcome: candidate.outcome, referenceOutcome, values: candidate.values, audit };
        lines.get(entry.criterion)?.push(line);
        // Défaut introduit : le legacy réussit, sans aucun avis (point 8).
        if (comparison === "worse" && referenceOutcome === "passed") introducedDefects.push(resultDefect(candidate, referenceOutcome));
        continue;
      }
      const line = gateLine(gate, name, entry, candidate, legacy, run.measure.candidateUsage);
      lines.get(entry.criterion)?.push(line);
      if (line.comparison === "worse" && line.referenceOutcome !== undefined) {
        introducedDefects.push(resultDefect(candidate, line.referenceOutcome));
      }
    }
  }

  const candidateScenarios = scenarioStatuses(run);
  const referenceScenarios = list.map((reference) => {
    const statuses = scenarioStatuses(reference);
    if (candidateScenarios.size !== statuses.size || [...candidateScenarios.keys()].some((id) => !statuses.has(id))) {
      throw new ScoreError(`The scenarios of ${run.measure.measureId} are not those of ${reference.measure.measureId}`);
    }
    return statuses;
  });
  for (const [scenario, { status, errors }] of candidateScenarios) {
    const referenceStatuses = referenceScenarios.map((statuses) => (statuses.get(scenario) as ScenarioResult).status);
    if (new Set(referenceStatuses.map((entry) => entry === "passed")).size > 1) {
      lines.get("fidelity")?.push({ scenario, comparison: "reference-unstable", outcome: status, referenceOutcomes: referenceStatuses });
      continue;
    }
    const referenceStatus = referenceStatuses[0] as ScenarioStatus;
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
  const throttling = gate === LIGHTHOUSE.gate && usage !== undefined ? { candidateCpuThrottling: cpuThrottling(usage) } : {};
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
    // Sans mesure du legacy citée, l'audit reste sans référence (#201).
    case "legacy-audit":
      return { ...base, comparison: "no-reference", ...throttling };
    case "run":
      throw new Error(`Result ${gate} ${name} decides the run category and has no line`);
    case "har-counters":
    case "axe-couples":
      throw new Error(`Result ${gate} ${name} is compared by score/readings.ts`);
    case "noisy":
      throw new Error(`Result ${gate} ${name} is a noisy reading`);
  }
}

function resultDefect({ gate, name, outcome, findings, error }: GateResult, referenceOutcome: GateResult["outcome"]): IntroducedDefect {
  return { gate, name, outcome, referenceOutcome, findings, ...(error === undefined ? {} : { error }) };
}

// Ligne d'un relevé bruité (#200, point D3) : la position de la valeur du
// run face à l'intervalle des références, métrique par métrique, sans effet
// sur l'état ; seule la médiane d'un outil se compare (score/campaign.ts).
function noisyLine(gate: string, name: string, candidate: GateResult, run: ScoreInput, readings: CampaignReadings): GateLine {
  if (gate !== LIGHTHOUSE.gate) throw new Error(`Result ${gate} ${name} is declared noisy, and only Lighthouse has metrics with a direction`);
  const usage = run.measure.candidateUsage;
  return { gate, name, outcome: candidate.outcome, values: candidate.values, comparison: "noisy", referenceIntervals: lighthousePositions(run, readings), ...(usage === undefined ? {} : { candidateCpuThrottling: cpuThrottling(usage) }) };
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
  const state = stateOfComparisons(results.map(({ comparison }) => comparison));
  return { state, better, worse, referenceNotEvaluable: pick("reference-not-evaluable"), referenceUnstable: pick("reference-unstable"), results };
}

// État d'un ensemble de comparaisons : sans référence si aucune n'est
// comparée ; mixte s'il y a du meilleur et du pire (une comparaison « mixte »
// compte pour les deux) ; sinon meilleur, pire ou égal. La règle de l'état
// d'un critère, que le rapport applique aussi à une partie d'un critère
// (#203).
export function stateOfComparisons(comparisons: readonly LineComparison[]): CriterionState {
  const better = comparisons.some((comparison) => comparison === "better" || comparison === "mixed");
  const worse = comparisons.some((comparison) => comparison === "worse" || comparison === "mixed");
  const compared = better || worse || comparisons.includes("equal");
  if (!compared) return "no-reference";
  return better && worse ? "mixed" : better ? "better" : worse ? "worse" : "equal";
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

// Même campagne (ADR 0011, #200, point A1, avec la correction de Karim du
// 03/12) : même commit du banc, même étalonnage, même empreinte de contexte
// des images. Les identifiants d'images ne se comparent pas : ils changent à
// chaque construction (attestations BuildKit, #102). L'image du navigateur et
// la version de Chromium sont fixées par le commit (image épinglée par
// empreinte) : une différence y est une anomalie du banc.
function checkSameCampaign(run: ScoreMeasure, reference: ScoreMeasure): void {
  checkCalibrationInputs(run);
  checkCalibrationInputs(reference);
  const differences = campaignDifferences(run, reference);
  if (differences.length > 0) throw new ScoreError(`Reference ${reference.measureId} is not of the same campaign as ${run.measureId}: ${differences.join(", ")}`);
}

// Une mesure comptée s'est faite sous un étalonnage valable (#113, cas 10) :
// l'empreinte de ses entrées est celle des entrées de l'étalonnage qu'elle
// cite. Une mesure d'avant #113, qui n'en porte aucune, reste lisible : une
// mesure comptée ne se retire jamais. La validité d'un diagnostic est libre.
export function checkCalibrationInputs(measure: ScoreMeasure): void {
  if (!measure.counted) return;
  const cited = asRecord(calibration(measure));
  const own = cited?.["measureInputsDigest"];
  const theirs = cited?.["calibrationInputsDigest"];
  if (own === undefined && theirs === undefined) return;
  if (typeof own !== "string" || own !== theirs) {
    throw new ScoreError(`Measure ${measure.measureId} is counted and its calibration inputs differ: measure ${String(own)}, calibration ${String(theirs)}`);
  }
}

// Écarts de campagne entre deux mesures ; vide si aucun. Refuse une mesure
// qui ne cite pas son commit, son étalonnage ou ses contextes d'images.
export function campaignDifferences(a: ScoreMeasure, b: ScoreMeasure): string[] {
  const browser = (measure: ScoreMeasure) => String(asRecord(measure.environment["browserImage"])?.["image"]);
  const chromium = (measure: ScoreMeasure) => String(measure.environment["chromium"]);
  return [
    ...(benchCommit(a) === benchCommit(b) ? [] : [`bench commit ${benchCommit(a)} against ${benchCommit(b)}`]),
    ...(calibrationDigest(a) === calibrationDigest(b) ? [] : [`calibration ${calibrationDigest(a)} against ${calibrationDigest(b)}`]),
    ...(imageContexts(a) === imageContexts(b) ? [] : [`image contexts ${imageContexts(a)} against ${imageContexts(b)}`]),
    ...(browser(a) === browser(b) ? [] : [`browser image ${browser(a)} against ${browser(b)}`]),
    ...(chromium(a) === chromium(b) ? [] : [`chromium ${chromium(a)} against ${chromium(b)}`]),
  ];
}

// Empreintes de contexte des images, en une chaîne aux clés triées.
function imageContexts(measure: ScoreMeasure): string {
  const contexts = asRecord(measure.environment["imageContexts"]);
  if (contexts === undefined || Object.keys(contexts).length === 0) throw new ScoreError(`Measure ${measure.measureId} has no image contexts (environment.imageContexts)`);
  return JSON.stringify(Object.fromEntries(Object.entries(contexts).toSorted(([x], [y]) => x.localeCompare(y))));
}

// Les références d'une campagne, chacune contrôlée (#200, points A2, A3, C2) :
// terminée, lisible entière, plantant chaque piège, compteurs HAR qui jugent
// à 0, constats d'axe entiers, mêmes scénarios.
export function checkReferences(references: readonly ScoreInput[], table: CriteriaTable = CRITERIA_TABLE, traps: TrapsFile = TRAPS): void {
  checkEachReference(references, table, traps);
  // Les contrôles de la comparaison (HAR à 0, constats d'axe entiers, mêmes
  // scénarios) portent sur les références : le legacy comparé à elles.
  const comparedToItself = compareToReference(references[0] as ScoreInput, references, table);
  void comparedToItself;
}

function checkEachReference(references: readonly ScoreInput[], table: CriteriaTable, traps: TrapsFile): void {
  for (const reference of references) {
    checkReference(reference, table);
    checkPlanted(reference, traps, table);
  }
}

// Issue d'un résultat jugé du legacy, au sens de la comparaison.
function issueOf(result: JudgedResult): "passed" | "failed" | "not-concluded" {
  if (gateResultPassed(result)) return "passed";
  return result.outcome === "failed" ? "failed" : "not-concluded";
}

export function benchCommit(measure: ScoreMeasure): string {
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

export function calibration(measure: ScoreMeasure): unknown {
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

