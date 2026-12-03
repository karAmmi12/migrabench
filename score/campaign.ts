// Campagne et relevés bruités (spec de l'étape 5, « Campagne et relevés
// bruités », ADR 0011, #200). Revue de conception validée par Karim le 03/12
// (commentaires de #200) :
//
// - Une campagne est un fichier versionné (results/campaigns/) qui liste ses
//   mesures comptées : un commit du banc, un étalonnage, une empreinte de
//   contexte des images, et toutes les mesures comptées du candidat de
//   référence à ce commit, dont cinq terminées (points A1 à A4).
// - Les cinq références vérifient le déterminisme : un relevé qui varie entre
//   elles passe dans la catégorie bruitée, avec son intervalle [min, max]
//   (points C1, C2) ; un résultat jugé ou un scénario qui varie n'a pas de
//   référence stable (point C3, `reference-unstable`) ; un couple d'axe qui
//   varie est écarté de la comparaison (point C4).
// - Lighthouse est bruité par déclaration (point C5) ; la médiane d'un outil
//   se compare à l'intervalle, dans le sens de la métrique (points D1 à D7).
//
// Fonctions pures, sur des fichiers déjà lus.
import type { GateResult, JudgedResult } from "../gates/result.ts";
import { CRITERIA_TABLE, type CriteriaTable, filedEntries, resultKey } from "./criteria.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { concluded } from "./readings.ts";

// Nombre de mesures du candidat de référence d'une campagne (ADR 0011).
export const CAMPAIGN_REFERENCES = 5;

// Sens d'une métrique : plus haut ou plus bas est meilleur (point D1).
export type Direction = "higher" | "lower";

export interface Interval {
  min: number;
  max: number;
}

export interface MedianComparison {
  // Infinie si plus de la moitié des runs n'ont pas le relevé (point D5).
  median: number;
  comparison: "better" | "equal" | "worse" | "reference-not-evaluable";
  // Runs complets comptés, et parmi eux ceux sans le relevé.
  denominator: number;
  notMeasured: number;
}

// Médiane des runs complets d'un outil face à l'intervalle des cinq
// références. Un run sans le relevé (`undefined` : non évaluable ou en
// erreur) compte pour la pire valeur, jamais retiré (point D5) : un candidat
// ne gagne rien à faire échouer la mesure. Intervalle fermé ; nombre pair de
// valeurs : moyenne des deux centrales (point D4).
export function medianAgainstInterval(values: readonly (number | undefined)[], interval: Interval | undefined, direction: Direction): MedianComparison {
  if (values.length === 0) throw new Error("A tool median needs at least one value: no complete run");
  const worst = direction === "higher" ? -Infinity : Infinity;
  const median = medianOf(values.map((value) => value ?? worst));
  const counts = { denominator: values.length, notMeasured: values.filter((value) => value === undefined).length };
  if (interval === undefined) return { median, comparison: "reference-not-evaluable", ...counts };
  const above = median > interval.max;
  const below = median < interval.min;
  const comparison = !above && !below ? "equal" : above === (direction === "higher") ? "better" : "worse";
  return { median, comparison, ...counts };
}

// Médiane d'une liste non vide ; nombre pair de valeurs : moyenne des deux
// centrales (point D4). Partagée par le profil d'outil (#202).
export function medianOf(values: readonly number[]): number {
  if (values.length === 0) throw new Error("A median needs at least one value");
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : centre(sorted[middle - 1] as number, sorted[middle] as number);
}

// Moyenne de deux valeurs centrales ; deux pires valeurs restent la pire.
function centre(a: number, b: number): number {
  return a === b ? a : (a + b) / 2;
}

// Métriques Lighthouse comparées, avec leur sens (points D1, D2) : les
// valeurs agrégées par la porte ; les `pass*.…` sont affichées seulement.
export const LIGHTHOUSE_METRICS = { score: "higher", lcp: "lower", tbt: "lower", cls: "lower", speedIndex: "lower" } as const satisfies Record<string, Direction>;
export type LighthouseMetric = keyof typeof LIGHTHOUSE_METRICS;
export const LIGHTHOUSE = { gate: "lighthouse", name: "performance" } as const;

// Résultats bruités par déclaration (point C5), ceux que la table range en
// `noisy` : bruités même quand leurs valeurs ne varient pas (point D7).
export function declaredNoisy(table: CriteriaTable = CRITERIA_TABLE): ReadonlySet<string> {
  return new Set(filedEntries(table).filter(([, { comparison }]) => comparison === "noisy").map(([key]) => key));
}

export interface DeterministicReading {
  gate: string;
  name: string;
  key: string;
  value: number;
}

export interface NoisyReading {
  gate: string;
  name: string;
  key: string;
  // Une valeur par référence, dans l'ordre des références.
  values: number[];
  interval: Interval;
}

export interface CampaignReadings {
  deterministic: DeterministicReading[];
  noisy: NoisyReading[];
  // Relevé sans valeur dans au moins une référence : aucun intervalle, et
  // aucune remesure, qui choisirait l'intervalle (point D6).
  notEvaluable: { gate: string; name: string; outcomes: GateResult["outcome"][] }[];
}

// Un relevé, au sens du déterminisme (point C1) : les valeurs d'un résultat
// mesuré, ou celles d'une gravité d'axe (comparée par ses couples).
function isReading(result: GateResult, axeSeverities: ReadonlySet<string>): boolean {
  return result.kind === "measured" || axeSeverities.has(resultKey(result.gate, result.name));
}

// Un relevé porte ses valeurs quand le résultat est mesuré, ou, pour une
// gravité d'axe, quand la porte a conclu.
function hasValues(result: GateResult): boolean {
  return result.kind === "measured" ? result.outcome === "measured" : concluded(result as JudgedResult);
}

// Déterminisme des relevés entre les références d'une campagne (points C1,
// C2, C5, D6, D7) : un relevé égal partout est déterministe ; un relevé qui
// varie, ou d'une porte bruitée par déclaration, est bruité, avec son
// intervalle [min, max]. `noisy` : les résultats bruités par déclaration,
// par « porte nom ».
export function campaignReadings(references: readonly ScoreInput[], noisy: ReadonlySet<string> = declaredNoisy(), table: CriteriaTable = CRITERIA_TABLE): CampaignReadings {
  const first = references[0];
  if (first === undefined) throw new ScoreError("A campaign needs at least one reference measure");
  const axeSeverities = new Set(filedEntries(table).filter(([, { comparison }]) => comparison === "axe-couples").map(([key]) => key));
  const readings: CampaignReadings = { deterministic: [], noisy: [], notEvaluable: [] };
  for (const { gate, name } of (first.measure.gates ?? []).filter((result) => isReading(result, axeSeverities))) {
    const results = references.map(({ measure }) => {
      const found = measure.gates?.find((entry) => entry.gate === gate && entry.name === name);
      if (found === undefined) throw new ScoreError(`Reference ${measure.measureId} has no result ${gate} ${name}`);
      return found;
    });
    if (!results.every(hasValues)) {
      readings.notEvaluable.push({ gate, name, outcomes: results.map(({ outcome }) => outcome) });
      continue;
    }
    const keys = [...new Set(results.flatMap(({ values }) => Object.keys(values)))];
    for (const key of keys) {
      const values = results.map(({ values: entry }, index) => {
        const value = entry[key];
        if (typeof value !== "number") throw new ScoreError(`Reference ${(references[index] as ScoreInput).measure.measureId} has no value ${key} in ${gate} ${name}`);
        return value;
      });
      const min = Math.min(...values);
      const max = Math.max(...values);
      if (noisy.has(resultKey(gate, name)) || min !== max) readings.noisy.push({ gate, name, key, values, interval: { min, max } });
      else readings.deterministic.push({ gate, name, key, value: min });
    }
  }
  return readings;
}

// Intervalle de chaque métrique Lighthouse ; absent si une référence n'a pas
// de valeur (point D6).
export function lighthouseIntervals(readings: CampaignReadings): Partial<Record<LighthouseMetric, Interval>> {
  const intervals: Partial<Record<LighthouseMetric, Interval>> = {};
  for (const metric of Object.keys(LIGHTHOUSE_METRICS) as LighthouseMetric[]) {
    const found = readings.noisy.find(({ gate, name, key }) => gate === LIGHTHOUSE.gate && name === LIGHTHOUSE.name && key === metric);
    if (found !== undefined) intervals[metric] = found.interval;
  }
  return intervals;
}

// Valeur Lighthouse d'une mesure ; `undefined` si la porte n'a pas mesuré.
export function lighthouseValue(input: ScoreInput, metric: LighthouseMetric): number | undefined {
  const result = input.measure.gates?.find(({ gate, name }) => gate === LIGHTHOUSE.gate && name === LIGHTHOUSE.name);
  if (result === undefined || result.outcome !== "measured") return undefined;
  const value = result.values[metric];
  if (typeof value !== "number") throw new ScoreError(`Measure ${input.measure.measureId} has no value ${metric} in ${LIGHTHOUSE.gate} ${LIGHTHOUSE.name}`);
  return value;
}

// Médiane des runs complets d'un outil face à l'intervalle des références,
// métrique par métrique (points D1 à D5). Le profil d'outil (#202) ne lui
// passe que des runs complets.
export function lighthouseMedians(runs: readonly ScoreInput[], readings: CampaignReadings): Record<LighthouseMetric, MedianComparison> {
  const intervals = lighthouseIntervals(readings);
  const entries = (Object.entries(LIGHTHOUSE_METRICS) as [LighthouseMetric, Direction][]).map(
    ([metric, direction]) => [metric, medianAgainstInterval(runs.map((run) => lighthouseValue(run, metric)), intervals[metric], direction)] as const,
  );
  return Object.fromEntries(entries) as Record<LighthouseMetric, MedianComparison>;
}

// Position d'une valeur face à un intervalle, dans le profil d'un run (#200,
// point D3) : un lieu, jamais un verdict ; seule la médiane d'un outil se
// compare (medianAgainstInterval).
export type IntervalPosition = "below" | "inside" | "above" | "not-measured" | "reference-not-evaluable";

export interface MetricPosition {
  min?: number;
  max?: number;
  position: IntervalPosition;
}

// Position de chaque métrique Lighthouse d'un run face aux intervalles des
// références.
export function lighthousePositions(run: ScoreInput, readings: CampaignReadings): Record<LighthouseMetric, MetricPosition> {
  const intervals = lighthouseIntervals(readings);
  const entries = (Object.keys(LIGHTHOUSE_METRICS) as LighthouseMetric[]).map((metric): [LighthouseMetric, MetricPosition] => {
    const interval = intervals[metric];
    if (interval === undefined) return [metric, { position: "reference-not-evaluable" }];
    const value = lighthouseValue(run, metric);
    const position: IntervalPosition = value === undefined ? "not-measured" : value < interval.min ? "below" : value > interval.max ? "above" : "inside";
    return [metric, { ...interval, position }];
  });
  return Object.fromEntries(entries) as Record<LighthouseMetric, MetricPosition>;
}
