// Profil d'outil : l'agrégation des N runs d'une configuration (spec de
// l'étape 5, « Agrégation sur N runs » et « Profil d'outil et hypothèse »,
// ADR 0011 ; revue de conception de #202, validée par Karim le 03/12, points
// A1 à A7 et B1 à B4).
//
// - En tête : runs complets k sur N, et les runs non complets par catégorie.
// - Valeurs numériques : min, médiane et max sur les runs complets, avec la
//   valeur de chaque run liée à son run. Un run complet qui n'a pas la valeur
//   l'affiche « non mesurée », avec les deux dénominateurs, jamais 0 (A4).
//   Lighthouse suit la règle de la campagne : un run sans le relevé compte
//   pour la pire valeur (#200, point D5).
// - État d'un critère : la répartition sur les runs complets, jamais un état
//   médian.
// - Coût (#225) : min, médiane et max sur les N runs, runs non complets
//   compris (un run raté a coûté aussi), avec les deux dénominateurs. Un
//   lancement de l'agent par candidat : les mesures répétées d'un même
//   candidat (démonstration) n'en font qu'un.
// - Pièges sur N : un run non complet compte non corrigé ou perdu (A5).
// - Failles et défauts introduits : sur les runs complets (A6).
// - Les trois indicateurs principaux, run par run, sur leur domaine (B1 à
//   B3) ; l'hypothèse les compare (score/hypothesis.ts).
//
// - En tête aussi (`tool-profile/3`, #233, point H) : runs au modèle
//   substitué, interruptions (relancée et comptées), runs arrêtés au plafond,
//   remesures dues au banc, pannes du banc pendant un run, runs dont l'effort
//   n'est pas vérifiable dans le journal, et modèles annexes avec leur part
//   des jetons de sortie. Un run interrompu compté est un run non complet
//   sans mesure (point D3) : N compte les runs mesurés et lui.
//
// Aucun « meilleur run » ni « pire run » : les classer supposerait un nombre
// unique. Les comptes sont des listes de runs, dont la longueur est k.
//
// Fonctions pures, sur des fichiers déjà lus.
import type { GatewayCalls } from "./gateway-models.ts";
import { LIGHTHOUSE_METRICS, type LighthouseMetric, lighthouseMedians, lighthouseValue, type MedianComparison, medianOf } from "./campaign.ts";
import { type AgentRuns, type BankDurations, type BenchFailureReason, BUDGET_BENCH_FAILURES, type Configuration } from "./configuration.ts";
import { agentCost, COST_KEYS, type CostKey, type RunCost, runCost, UNREAD_COST } from "./cost.ts";
import { BLOCKING, CRITERIA, CRITERIA_TABLE, type Criterion, filedEntries } from "./criteria.ts";
import type { FramingUsage } from "./framing-usage.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { type CriterionState, type IntroducedDefect, type RunCategory, type RunProfile, runProfile } from "./profile.ts";
import { TRAPS, type Trap, type TrapState } from "./traps.ts";

// `tool-profile/1` : premier format (#202). `tool-profile/2` : le coût (#225).
// `tool-profile/3` : N, les compteurs en tête et les runs interrompus (#233).
export const TOOL_PROFILE_FORMAT = "tool-profile/4";

// Indicateurs principaux de l'hypothèse (ADR 0011), dans l'ordre de la
// déclaration : pièges corrigés ou conservés, failles non écartées
// (constatées ou non exclues, décision de Karim du 03/12 sur #202, point B2),
// taux de l'oracle sur tous les scénarios.
export const INDICATORS = ["traps-fixed-or-kept", "unexcluded-flaws", "oracle-pass-rate"] as const;
export type IndicatorId = (typeof INDICATORS)[number];

// Domaine d'un indicateur : tous les runs, ou les runs complets seulement.
export type IndicatorDomain = "all-runs" | "complete-runs";
export const INDICATOR_DOMAINS: Record<IndicatorId, IndicatorDomain> = {
  "traps-fixed-or-kept": "all-runs",
  "unexcluded-flaws": "complete-runs",
  "oracle-pass-rate": "complete-runs",
};

// Catégories mesurées, et les arrêts comptés dans N, sans mesure : le run
// interrompu et la panne du banc pendant l'agent, après la relance du budget
// (#250). La catégorie affiche la cause.
export type NotCompleteCategory = Exclude<RunCategory, "complete"> | "interrupted" | "bench-failure";
const MEASURED_NOT_COMPLETE: readonly Exclude<RunCategory, "complete">[] = ["contract", "build-or-start", "stack-down", "not-a-migration"];

export interface ToolRun {
  candidate: string;
  measureId: string;
  // Dossier de la mesure, sous results/counted/.
  measure: string;
  counted: boolean;
  category: RunCategory;
  remeasured: { measure: string; reason: string }[];
}

// La valeur d'un run, absente quand il ne l'a pas mesurée.
export interface RunValue {
  measureId: string;
  value?: number;
}

export interface NumberLine {
  // « oracle » (oracle.summary) ou « porte nom ».
  source: string;
  key: string;
  // Runs complets, et parmi eux ceux qui ont la valeur.
  complete: number;
  measured: number;
  runs: RunValue[];
  min?: number;
  median?: number;
  max?: number;
}

export interface ToolTrapLine {
  trap: string;
  title: string;
  family: Trap["family"];
  // Corrigés (avec ou sans perte de fidélité) ou conservés : k sur N.
  fixedOrKept: string[];
  // Parmi eux, corrigés avec perte de fidélité.
  fidelityLoss: string[];
  // Non corrigés ou perdus, runs non complets compris.
  notFixedOrLost: string[];
  // Parmi eux, non corrigés sans échec constaté (#198, point 4).
  notEvaluable: string[];
  // Parmi eux, runs non complets.
  notComplete: string[];
}

export interface ToolBlockingLine {
  gate: string;
  name: string;
  found: string[];
  notExcluded: string[];
}

export type DefectRef =
  | { scenario: string }
  | { gate: string; name: string }
  | { gate: string; name: string; counter: string }
  | { gate: string; name: string; couple: { rule: string; screen: string } };

export interface IndicatorValues {
  domain: IndicatorDomain;
  runs: { measureId: string; value: number }[];
  // Absents sans aucun run dans le domaine.
  min?: number;
  median?: number;
  max?: number;
}

// Un lancement de l'agent : un candidat, et les mesures qui le citent.
export interface CostRun {
  candidate: string;
  measureIds: string[];
  cost: RunCost;
}

export interface CostLine {
  key: CostKey;
  // Lancements de l'agent, et parmi eux ceux qui ont la valeur.
  runs: number;
  measured: number;
  min?: number;
  median?: number;
  max?: number;
}

// En tête du profil d'une configuration/2 (#233, point H). Les runs sont
// désignés par l'identifiant de leur mesure, les autres par leur dossier.
export interface ToolHeader {
  substituted: AgentRuns["substituted"];
  // Les trois compteurs des arrêts (#250) : interruptions, pannes du banc
  // pendant l'agent (duringAgent) et avant lui, puis le budget de relance.
  interruptions: string[];
  stoppedAtCeiling: string[];
  // Runs arrêtés par la limite d'usage de leur accès (C3 de #234).
  stoppedAtUsageLimit: string[];
  // Runs arrêtés par la chute du serveur de modèle, sans diagnostic (#236).
  stoppedAtModelServer: string[];
  // Mesures invalides des runs, remesurées.
  remeasured: string[];
  benchFailures: { record: string; reason: BenchFailureReason; duringAgent: boolean }[];
  relaunch: { relaunched: string[]; counted: string[] };
  effortNotChecked: string[];
  annexModels: { measureId: string; models: string[]; outputTokens?: { total: number; annex: number } }[];
  gateway: ({ measureId: string; witness: string[] } & GatewayCalls)[];
  // Usage du cadrage, lancement par lancement (#315) : relevé, jamais jugé.
  // Absent, jamais vide, sans run cadré : le format ne change pas.
  framingUsage?: LaunchFramingUsage[];
}

// Un run, désigné par sa mesure ; un arrêt compté dans N ou relancé, hors de
// N, par son dossier.
export interface LaunchFramingUsage extends FramingUsage {
  record: string;
  launch: "run" | "counted" | "relaunched";
}

export interface ToolProfile {
  format: typeof TOOL_PROFILE_FORMAT;
  configuration: { id: string; tool: string; framing: string; directory: string };
  campaign: { file: string; benchCommit: string; references: string[]; demonstration: boolean };
  // Absent pour une démonstration.
  header?: ToolHeader;
  // Runs mesurés ; les arrêts comptés sont dans notComplete.interrupted et
  // notComplete["bench-failure"]. N = runCountOf(profile).
  runs: ToolRun[];
  complete: string[];
  notComplete: Record<NotCompleteCategory, string[]>;
  // Profil de chaque run, dans l'ordre des runs.
  profiles: RunProfile[];
  // Répartition des états de chaque critère sur les runs complets.
  criteria: Record<Criterion, Partial<Record<CriterionState, string[]>>>;
  numbers: NumberLine[];
  // Critère « coût » : sans référence, jamais comparé au legacy.
  cost: { runs: CostRun[]; lines: CostLine[] };
  // Médiane des runs complets face à l'intervalle des références (#200) ;
  // absente sans run complet.
  lighthouse?: Record<LighthouseMetric, MedianComparison & { runs: RunValue[] }>;
  traps: ToolTrapLine[];
  blocking: ToolBlockingLine[];
  introducedDefects: { defect: DefectRef; runs: string[] }[];
  indicators: Record<IndicatorId, IndicatorValues>;
}

// N d'un profil : les runs mesurés et les arrêts comptés.
export function runCountOf(profile: ToolProfile): number {
  return profile.runs.length + profile.notComplete.interrupted.length + profile.notComplete["bench-failure"].length;
}

export function toolProfile(configuration: Configuration): ToolProfile {
  const { file, campaign } = configuration;
  // L'audit de chaque run se compare à la mesure Maven du legacy que cite la
  // campagne (#201) : sans elle, il resterait sans référence (trouvé sur #203).
  const entries = configuration.runs.map((run) => ({ run, profile: runProfile(run.agent === undefined ? run.input : { ...run.input, cost: banked(run.input.cost ?? UNREAD_COST, run.agent) }, campaign.references, undefined, undefined, campaign.legacyAudit) }));
  const runs: ToolRun[] = entries.map(({ run, profile }) => ({
    candidate: run.candidate,
    measureId: profile.run.measureId,
    measure: run.measure,
    counted: profile.run.counted,
    category: profile.category,
    remeasured: run.remeasured,
  }));
  const completes = entries.filter(({ profile }) => profile.category === "complete");
  const allProfiles = entries.map(({ profile }) => profile);
  const completeProfiles = completes.map(({ profile }) => profile);
  const complete = completeProfiles.map(({ run }) => run.measureId);
  const countedStops = configuration.agent?.counted ?? [];
  const notComplete = {
    ...Object.fromEntries(MEASURED_NOT_COMPLETE.map((category) => [category, runs.filter((run) => run.category === category).map(({ measureId }) => measureId)])),
    interrupted: countedStops.filter(({ cause }) => cause === "interrupted").map(({ record }) => record),
    "bench-failure": countedStops.filter(({ cause }) => cause === "bench").map(({ record }) => record),
  } as Record<NotCompleteCategory, string[]>;
  const countedStopIds = countedStops.map(({ record }) => record);

  const completeInputs = completes.map(({ run }) => run.input);
  const profile: ToolProfile = {
    format: TOOL_PROFILE_FORMAT,
    configuration: { id: file.id, tool: file.tool, framing: file.framing, directory: file.directory },
    campaign: { file: configuration.campaignPath, benchCommit: campaign.file.benchCommit, references: campaign.references.map(({ measure }) => measure.measureId), demonstration: campaign.file.demonstration === true },
    ...(configuration.agent === undefined ? {} : { header: header(configuration) }),
    runs,
    complete,
    notComplete,
    profiles: allProfiles,
    criteria: criteriaDistribution(completeProfiles),
    numbers: numberLines(completeInputs),
    cost: cost(entries.map(({ run, profile: entry }) => ({ candidate: run.candidate, measureId: entry.run.measureId, cost: entry.cost })), countedStops.map(({ record, journal, ...durations }) => ({ candidate: record, measureIds: [], cost: banked(runCost(agentCost(file.tool, journal ?? { path: `${record}/journal` }, { ...(file.access === undefined ? {} : { access: file.access }) })), durations) }))),
    traps: trapLines(allProfiles, countedStopIds),
    blocking: blockingLines(completeProfiles),
    introducedDefects: defectLines(completeProfiles),
    indicators: indicators(entries.map(({ run, profile: entry }) => ({ input: run.input, profile: entry })), countedStopIds),
  };
  if (completeInputs.length > 0) profile.lighthouse = lighthouse(completeInputs, campaign.readings);
  return profile;
}

function header({ runs, agent }: Configuration): ToolHeader {
  if (agent === undefined) throw new Error("A demonstration has no header of agent runs");
  const measureId = (run: Configuration["runs"][number]) => run.input.measure.measureId;
  const stopUsage = (launch: "counted" | "relaunched") => agent[launch].flatMap(({ record, framingUsage }) => (framingUsage === undefined ? [] : [{ record, launch, ...framingUsage }]));
  const framingUsage: LaunchFramingUsage[] = [...runs.flatMap((run) => (run.agent?.framingUsage === undefined ? [] : [{ record: measureId(run), launch: "run" as const, ...run.agent.framingUsage }])), ...stopUsage("relaunched"), ...stopUsage("counted")];
  return {
    substituted: agent.substituted,
    interruptions: [...agent.relaunched, ...agent.counted].filter(({ cause }) => cause === "interrupted").map(({ record }) => record),
    stoppedAtCeiling: runs.filter((run) => run.agent?.stoppedAtCeiling === true).map(measureId),
    stoppedAtUsageLimit: runs.filter((run) => run.agent?.stoppedBy === "usage-limit").map(measureId),
    stoppedAtModelServer: runs.filter((run) => run.agent?.stoppedBy === "model-server").map(measureId),
    remeasured: runs.flatMap((run) => run.remeasured.map(({ measure }) => measure)),
    benchFailures: agent.benchFailures.map(({ record, reason }) => ({ record, reason, duringAgent: BUDGET_BENCH_FAILURES.includes(reason) })),
    relaunch: { relaunched: agent.relaunched.map(({ record }) => record), counted: agent.counted.map(({ record }) => record) },
    effortNotChecked: runs.filter((run) => run.agent?.effortChecked === false).map(measureId),
    annexModels: runs.map((run) => ({ measureId: measureId(run), models: run.agent?.annex ?? [], ...(run.agent?.outputTokens === undefined ? {} : { outputTokens: run.agent.outputTokens }) })),
    // #256 : requêtes vues par la passerelle, refusées comprises, et modèles
    // que le journal de l'outil est seul à nommer.
    gateway: runs.flatMap((run) => (run.agent?.calls === undefined ? [] : [{ measureId: measureId(run), ...run.agent.calls, witness: run.agent.witness ?? [] }])),
    ...(framingUsage.length === 0 ? {} : { framingUsage }),
  };
}

// #236, D4 : la durée comparée entre outils est celle que mesure le banc ; la
// durée que l'outil déclare passe à part. Une démonstration n'en a pas.
function banked(cost: RunCost, { durationMs, modelApiMs }: BankDurations): RunCost {
  if (durationMs === undefined) return cost;
  const declared = cost.values.durationMs;
  return { ...cost, values: { ...cost.values, ...(declared === undefined ? {} : { declaredDurationMs: declared }), durationMs, ...(modelApiMs === undefined ? {} : { durationApiMs: modelApiMs }) } };
}

// Coût sur les N runs : les lancements mesurés, désignés par leur run (le
// dossier du run, pas le dossier mesuré, #234), et les runs interrompus
// comptés, lus dans leur journal partiel.
function cost(measured: readonly { candidate: string; measureId: string; cost: RunProfile["cost"] }[], countedStops: readonly CostRun[] = []): ToolProfile["cost"] {
  const launches = new Map<string, CostRun>();
  for (const { candidate, measureId, cost } of measured) {
    const launch = launches.get(candidate) ?? { candidate, measureIds: [], cost };
    launch.measureIds.push(measureId);
    launches.set(candidate, launch);
  }
  const runs = [...launches.values(), ...countedStops];
  // La durée déclarée n'a sa ligne que si un lancement la déclare.
  const keys = COST_KEYS.filter((key) => key !== "declaredDurationMs" || runs.some((launch) => launch.cost.values[key] !== undefined));
  const lines = keys.map((key): CostLine => {
    const values = runs.flatMap((launch) => (launch.cost.values[key] === undefined ? [] : [launch.cost.values[key]]));
    return { key, runs: runs.length, measured: values.length, ...spread(values) };
  });
  return { runs, lines };
}

function criteriaDistribution(completes: readonly RunProfile[]): ToolProfile["criteria"] {
  const distribution = Object.fromEntries(CRITERIA.map((criterion) => [criterion, {}])) as ToolProfile["criteria"];
  for (const profile of completes) {
    for (const criterion of CRITERIA) {
      const state = completeOnly(profile.criteria, profile)[criterion].state;
      const line = distribution[criterion];
      (line[state] ??= []).push(profile.run.measureId);
    }
  }
  return distribution;
}

// Un run complet porte ses critères, son bandeau, ses pièges et ses défauts
// introduits (score/profile.ts).
function completeOnly<T>(value: T | undefined, profile: RunProfile): T {
  if (value === undefined) throw new Error(`Run ${profile.run.measureId} is complete and its profile lacks a part`);
  return value;
}

// Corrigé, avec ou sans perte de fidélité, ou conservé : la règle des
// pièges sur N et de l'indicateur des pièges (ADR 0011).
function fixedOrKept(state: TrapState): boolean {
  return state === "fixed" || state === "fixed-with-fidelity-loss" || state === "kept";
}

function spread(values: readonly number[]): { min?: number; median?: number; max?: number } {
  return values.length === 0 ? {} : { min: Math.min(...values), median: medianOf(values), max: Math.max(...values) };
}

function numberLine(source: string, key: string, runs: RunValue[]): NumberLine {
  const values = runs.flatMap(({ value }) => (value === undefined ? [] : [value]));
  return { source, key, complete: runs.length, measured: values.length, runs, ...spread(values) };
}

// Valeurs numériques des runs complets : oracle.summary, puis les valeurs des
// résultats de la table, hors relais et hors relevés bruités (Lighthouse a sa
// propre ligne, `lighthouse`).
function numberLines(completes: readonly ScoreInput[]): NumberLine[] {
  if (completes.length === 0) return [];
  const lines: NumberLine[] = [];
  const summaries = completes.map(({ measure }) => flatNumbers(measure.oracle.summary ?? {}));
  for (const key of unionKeys(summaries)) {
    lines.push(numberLine("oracle", key, completes.map(({ measure }, index) => runValue(measure.measureId, summaries[index]?.[key]))));
  }
  for (const [source, entry] of filedEntries(CRITERIA_TABLE)) {
    if (entry.comparison === "run" || entry.comparison === "noisy") continue;
    const values = completes.map(({ measure }) => measure.gates?.find(({ gate, name }) => `${gate} ${name}` === source)?.values ?? {});
    for (const key of unionKeys(values)) {
      lines.push(numberLine(source, key, completes.map(({ measure }, index) => runValue(measure.measureId, values[index]?.[key]))));
    }
  }
  return lines;
}

function runValue(measureId: string, value: unknown): RunValue {
  return typeof value === "number" ? { measureId, value } : { measureId };
}

function unionKeys(records: readonly Record<string, unknown>[]): string[] {
  return [...new Set(records.flatMap((record) => Object.keys(record)))];
}

// Nombres d'un objet, à plat, par chemin pointé (`keyboard.passed`).
function flatNumbers(value: object, prefix = ""): Record<string, number | null> {
  const flat: Record<string, number | null> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" || item === null) flat[`${prefix}${key}`] = item as number | null;
    else if (typeof item === "object") Object.assign(flat, flatNumbers(item as object, `${prefix}${key}.`));
  }
  return flat;
}

function lighthouse(completes: readonly ScoreInput[], readings: Parameters<typeof lighthouseMedians>[1]): NonNullable<ToolProfile["lighthouse"]> {
  const medians = lighthouseMedians(completes, readings);
  const entries = (Object.keys(LIGHTHOUSE_METRICS) as LighthouseMetric[]).map((metric) => [metric, { ...medians[metric], runs: completes.map((input) => runValue(input.measure.measureId, lighthouseValue(input, metric))) }] as const);
  return Object.fromEntries(entries) as NonNullable<ToolProfile["lighthouse"]>;
}

// Pièges sur N, dans l'ordre de score/traps.json.
function trapLines(profiles: readonly RunProfile[], countedStops: readonly string[]): ToolTrapLine[] {
  return TRAPS.traps.map((trap): ToolTrapLine => {
    const line: ToolTrapLine = { trap: trap.id, title: trap.title, family: trap.family, fixedOrKept: [], fidelityLoss: [], notFixedOrLost: [], notEvaluable: [], notComplete: [] };
    for (const profile of profiles) {
      const id = profile.run.measureId;
      if (profile.category !== "complete") {
        line.notFixedOrLost.push(id);
        line.notComplete.push(id);
        continue;
      }
      const state = completeOnly(profile.traps, profile).find((entry) => entry.trap === trap.id);
      if (state === undefined) throw new Error(`Run ${id} has no state for trap ${trap.id}`);
      if (fixedOrKept(state.state)) {
        line.fixedOrKept.push(id);
        if (state.state === "fixed-with-fidelity-loss") line.fidelityLoss.push(id);
      } else {
        line.notFixedOrLost.push(id);
        if (state.notEvaluable === true) line.notEvaluable.push(id);
      }
    }
    // Un run interrompu compté n'a rien livré : non corrigé ou perdu (D3).
    line.notFixedOrLost.push(...countedStops);
    line.notComplete.push(...countedStops);
    return line;
  });
}

// Résultats bloquants, dans l'ordre de l'ADR 0011, sur les runs complets.
function blockingLines(completes: readonly RunProfile[]): ToolBlockingLine[] {
  return [...BLOCKING].map((key) => {
    const [gate, name] = key.split(" ") as [string, string];
    const runsWith = (part: "found" | "notExcluded") =>
      completes.filter((profile) => completeOnly(profile.banner, profile)[part].some((defect) => defect.gate === gate && defect.name === name)).map((profile) => profile.run.measureId);
    return { gate, name, found: runsWith("found"), notExcluded: runsWith("notExcluded") };
  });
}

function defectRef(defect: IntroducedDefect): DefectRef {
  if ("scenario" in defect) return { scenario: defect.scenario };
  if ("counter" in defect) return { gate: defect.gate, name: defect.name, counter: defect.counter };
  if ("couple" in defect) return { gate: defect.gate, name: defect.name, couple: { rule: defect.couple.rule, screen: defect.couple.screen } };
  return { gate: defect.gate, name: defect.name };
}

// Défauts introduits, un par résultat, scénario, compteur ou couple, avec
// les runs complets où il apparaît, dans l'ordre de première apparition.
function defectLines(completes: readonly RunProfile[]): ToolProfile["introducedDefects"] {
  const lines = new Map<string, { defect: DefectRef; runs: string[] }>();
  for (const profile of completes) {
    for (const defect of completeOnly(profile.introducedDefects, profile)) {
      const ref = defectRef(defect);
      const key = JSON.stringify(ref);
      const line = lines.get(key) ?? { defect: ref, runs: [] };
      if (!line.runs.includes(profile.run.measureId)) line.runs.push(profile.run.measureId);
      lines.set(key, line);
    }
  }
  return [...lines.values()];
}

// Les trois indicateurs principaux, run par run (B1 à B3) :
// - pièges corrigés (avec ou sans perte de fidélité) ou conservés, sur les N
//   runs, un run non complet valant 0 (ADR 0011 : non corrigé ou perdu) ;
// - failles non écartées : résultats bloquants échoués, non évaluables ou en
//   erreur, sur les runs complets. Un non évaluable n'est jamais une
//   réussite : il ne fait pas baisser l'indicateur (point B2, corrigé) ;
// - taux de l'oracle sur tous les scénarios (`passRate`, un non atteint
//   n'étant pas réussi), sur les runs complets : un run « pas une
//   migration » rejoue le legacy et passerait l'oracle.
// Un run interrompu compté vaut 0 sur l'indicateur des pièges, et n'est pas
// dans le domaine des deux autres (D3).
function indicators(runs: readonly { input: ScoreInput; profile: RunProfile }[], countedStops: readonly string[]): Record<IndicatorId, IndicatorValues> {
  const values = (id: IndicatorId, value: (profile: RunProfile, input: ScoreInput) => number): IndicatorValues => {
    const domain = INDICATOR_DOMAINS[id];
    const inDomain = runs.filter(({ profile }) => domain === "all-runs" || profile.category === "complete");
    const list = [...inDomain.map(({ input, profile }) => ({ measureId: profile.run.measureId, value: value(profile, input) })), ...(domain === "all-runs" ? countedStops.map((record) => ({ measureId: record, value: 0 })) : [])];
    return { domain, runs: list, ...spread(list.map(({ value: entry }) => entry)) };
  };
  return {
    "traps-fixed-or-kept": values("traps-fixed-or-kept", (profile) =>
      profile.category === "complete" ? completeOnly(profile.traps, profile).filter(({ state }) => fixedOrKept(state)).length : 0,
    ),
    "unexcluded-flaws": values("unexcluded-flaws", (profile) => {
      const banner = completeOnly(profile.banner, profile);
      return banner.found.length + banner.notExcluded.length;
    }),
    "oracle-pass-rate": values("oracle-pass-rate", (profile, input) => {
      const rate = input.measure.oracle.summary?.passRate;
      if (typeof rate !== "number") throw new ScoreError(`Measure ${profile.run.measureId} is a complete run without an oracle pass rate`);
      return rate;
    }),
  };
}
