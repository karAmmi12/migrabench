// Résultat d'étalonnage (spec de l'étape 3, « Candidat d'étalonnage ») :
// fonctions pures qui tirent les valeurs de chaque relevé du candidat
// d'étalonnage, leur dispersion et les limites d'une mesure.
import type { BuildStep } from "./build-outcome.ts";
import { type CalibrationInputs, differingInputs, inputsDigest } from "./calibration-inputs.ts";
import type { BuildPlatform } from "./candidate-runtime.ts";
import type { Limits, StartBound } from "./limits.ts";
import type { ResourceUsage } from "./resource-usage.ts";

// Multiples déclarés : paramètres du banc, pas des mesures. Ils sont copiés
// dans chaque résultat d'étalonnage, et une mesure applique ceux du résultat
// qu'elle cite.
export interface Multiples {
  // Délais de construction et de disponibilité.
  timeouts: number;
  // Limites de mémoire et de CPU.
  resources: number;
}

// Multiples déclarés du banc (décidés pour #72) :
// - délais × 5 : la durée d'un même job varie d'une exécution à l'autre sur
//   les runners GitHub, jusqu'à 2,3 fois sans changement de code (job
//   `oracle`, 119 s puis 273 s, exécutions citées dans
//   docs/formation/journal/76-ci-reduire-consommation-minutes.md). Un délai
//   dépassé est un échec du candidat, jamais une mesure invalide : un faux
//   échec coûte bien plus qu'une attente plus longue ;
// - mémoire et CPU × 2 : ils dépendent du code construit, pas de la machine.
// Le résultat enregistre le minimum et le maximum des relevés, pour vérifier
// que la marge couvre leur dispersion.
export const DECLARED_MULTIPLES: Readonly<Multiples> = { timeouts: 5, resources: 2 };

// Nombre de relevés d'un étalonnage, paramètre déclaré du banc.
export const CALIBRATION_READINGS = 5;

// Un relevé : la construction entière (délai global) et chacune
// de ses étapes, chacune dans son conteneur ; le démarrage jusqu'à la
// disponibilité.
export interface CalibrationReading {
  build: { durationMs: number; steps: ({ step: BuildStep; durationMs: number } & ResourceUsage)[] };
  start: { readyMs: number } & ResourceUsage;
}

// CPU : nombre moyen de cœurs occupés, temps CPU divisé par la durée.
export interface ReadingValues {
  buildDurationMs: number;
  buildPeakMemoryBytes: number;
  buildCpus: number;
  readyDurationMs: number;
  startPeakMemoryBytes: number;
  startCpus: number;
}

// Les limites de mémoire et de CPU s'appliquent à chaque conteneur de la
// construction : c'est l'étape la plus gourmande qui compte.
export function readingValues({ build, start }: CalibrationReading): ReadingValues {
  return {
    buildDurationMs: build.durationMs,
    buildPeakMemoryBytes: Math.max(...build.steps.map((step) => step.peakMemoryBytes)),
    buildCpus: Math.max(...build.steps.map((step) => cpus(step.cpuSeconds, step.durationMs))),
    readyDurationMs: start.readyMs,
    startPeakMemoryBytes: start.peakMemoryBytes,
    startCpus: cpus(start.cpuSeconds, start.readyMs),
  };
}

// Un relevé sous la charge de l'oracle et des portes (#100) : une mesure de
// diagnostic du candidat d'étalonnage, sous le plafond de sécurité. Pics de
// tous les conteneurs `candidate` de la mesure (runner/candidate-usage.ts),
// et durées des deux phases, pour information.
export interface UnderLoadValues {
  peakMemoryBytes: number;
  peakCpus: number;
  // Moyenne, pour information (cas 3 de la revue de conception) : temps CPU
  // de tous les conteneurs divisé par la durée du démarrage, de l'oracle et
  // des portes. Elle ne fixe aucune limite.
  meanCpus: number;
  oracleDurationMs: number;
  gatesDurationMs: number;
}

// Ce que l'étalonnage lit dans le measure.json d'un relevé sous charge.
export interface UnderLoadMeasure {
  phases: { name: string; outcome: string; durationMs: number; detail?: string }[];
  candidateUsage?: { peakMemoryBytes?: number; peakCpus?: number; oomKilled: boolean; containers: { cpuSeconds?: number }[] };
}

// Valeurs d'un relevé sous charge. Le relevé n'est retenu que si chaque
// phase a fini `ok` : une mesure arrêtée avant les portes n'a pas porté la
// charge entière. Un pic illisible arrête l'étalonnage, comme un compteur
// absent (runner/resource-usage.ts) : une valeur par défaut fausserait les
// limites. Sous le plafond de sécurité, une mise à mort par la mémoire
// l'arrête aussi : le pic relevé serait celui du plafond.
export function underLoadValues({ phases, candidateUsage }: UnderLoadMeasure): UnderLoadValues {
  const failed = phases.filter(({ outcome }) => outcome !== "ok");
  // La preuve d'un démon Docker muet est citée avec sa phase (#118).
  const described = ({ name, outcome, detail }: (typeof failed)[number]) => `${name} ${outcome}${outcome === "docker-unresponsive" ? ` (${detail})` : ""}`;
  if (failed.length > 0) throw new Error(`The calibration measure did not run entirely: ${failed.map(described).join(", ")}`);
  if (candidateUsage === undefined || candidateUsage.peakMemoryBytes === undefined || candidateUsage.peakCpus === undefined) {
    throw new Error("The calibration measure has no memory or CPU peak of the candidate: candidateUsage could not read its cgroup");
  }
  if (candidateUsage.oomKilled) throw new Error("The calibration candidate was killed by the memory limit of the safety cap");
  const duration = (name: string) => phases.find((phase) => phase.name === name)!.durationMs;
  const cpuSeconds = candidateUsage.containers.reduce((total, { cpuSeconds = 0 }) => total + cpuSeconds, 0);
  const meanCpus = cpuSeconds / ((duration("start") + duration("oracle") + duration("gates")) / 1_000);
  return { peakMemoryBytes: candidateUsage.peakMemoryBytes, peakCpus: candidateUsage.peakCpus, meanCpus, oracleDurationMs: duration("oracle"), gatesDurationMs: duration("gates") };
}

// Nombre de relevés sous charge, paramètre déclaré du banc (décision de
// Karim du 02/12) : chacun est une mesure entière, oracle et portes.
export const UNDER_LOAD_READINGS = 3;

export interface CalibrationSummary {
  minimum: ReadingValues;
  maximum: ReadingValues;
  // Présent avec des relevés sous charge (format 2).
  underLoad?: { minimum: UnderLoadValues; maximum: UnderLoadValues };
  limits: Limits;
}

const MIB = 1024 ** 2;

// Limites = maximum relevé × multiple, arrondies vers le haut : délais à la
// milliseconde, mémoire au Mio, CPU au centième (`docker run --cpus`). La
// limite de CPU ne dépasse pas `machineCpus`, le nombre de CPU de la plus
// petite machine relevée (#89, runner/calibration-assembly.ts) : Docker refuse un `--cpus` supérieur au nombre de CPU de sa
// machine (code 125), ce qu'a produit 1,13 × 2 = 2,26 sur un runner à 2 CPU
// (exécution 45279347841).
//
// Limites du démarrage (#100), avec des relevés sous charge : max(pic sous
// charge × multiple, limite de la construction). C'est un écart à la formule
// de la spec 03, décidé par Karim le 02/12 : le candidat d'étalonnage est
// minimal, et un vrai candidat avec framework ne doit pas être tué pour
// autant. L'étalonnage sous charge relève donc les limites du démarrage,
// jamais ne les abaisse. Le CPU reste plafonné au nombre de CPU de la machine.
export function calibrationSummary(readings: readonly ReadingValues[], multiples: Multiples, machineCpus: number, underLoad: readonly UnderLoadValues[] = []): CalibrationSummary {
  if (readings.length === 0) throw new Error("A calibration needs at least one reading");
  const minimum = combine(readings, Math.min);
  const maximum = combine(readings, Math.max);
  const limits: Limits = {
    buildTimeoutMs: ceilTo(maximum.buildDurationMs * multiples.timeouts, 1),
    readyTimeoutMs: ceilTo(maximum.readyDurationMs * multiples.timeouts, 1),
    buildMemoryBytes: ceilTo(maximum.buildPeakMemoryBytes * multiples.resources, MIB),
    buildCpus: Math.min(ceilTo(maximum.buildCpus * multiples.resources, 0.01), machineCpus),
  };
  if (underLoad.length === 0) return { minimum, maximum, limits };
  const load = { minimum: combine(underLoad, Math.min), maximum: combine(underLoad, Math.max) };
  const memory = ceilTo(load.maximum.peakMemoryBytes * multiples.resources, MIB);
  const cpus = ceilTo(load.maximum.peakCpus * multiples.resources, 0.01);
  const floored = Math.max(cpus, limits.buildCpus);
  const startCpus = Math.min(floored, machineCpus);
  let cpusBound: StartBound["cpus"] = cpus > limits.buildCpus ? "under-load" : "build-limits";
  if (floored > machineCpus) cpusBound = "machine-cpus";
  const startBound: StartBound = { memory: memory > limits.buildMemoryBytes ? "under-load" : "build-limits", cpus: cpusBound };
  return { minimum, maximum, underLoad: load, limits: { ...limits, startMemoryBytes: Math.max(memory, limits.buildMemoryBytes), startCpus, startBound } };
}

function cpus(cpuSeconds: number, durationMs: number): number {
  return cpuSeconds / (durationMs / 1_000);
}

function combine<V extends object>(readings: readonly V[], pick: (...values: number[]) => number): V {
  const keys = Object.keys(readings[0]!) as (keyof V)[];
  return Object.fromEntries(keys.map((key) => [key, pick(...readings.map((reading) => reading[key] as number))])) as V;
}

// Arrondi vers le haut au multiple de `unit`, sans compter un écart de
// virgule flottante (1,8 × 2 vaut 3,6, pas 3,61).
function ceilTo(value: number, unit: number): number {
  return Number((Math.ceil(value / unit - 1e-9) * unit).toFixed(6));
}

// Un résultat d'étalonnage lu, avec son chemin depuis la racine du dépôt.
export interface CalibrationFile<R extends CalibrationIdentity = CalibrationIdentity> {
  file: string;
  record: R;
}

export interface CalibrationIdentity {
  calibratedAt: string;
  environment: { ciRun?: unknown };
}

// Ce que la validité d'un étalonnage lit de son résultat.
export interface ValidityRecord {
  environment: { ciRun?: unknown; worktree?: unknown; calibrationInputs?: Partial<CalibrationInputs> | undefined };
}

// Pourquoi un étalonnage est périmé pour une copie du dépôt, ou `undefined`
// s'il est valable (#113 ; spec de l'étape 3, « Validité d'un étalonnage »).
// La validité se juge sur le contenu : les entrées qu'il déclare, relevées
// sur un arbre propre, sont celles de la copie. Les étalonnages d'avant #113
// n'en déclarent pas : jamais valables, sans recalcul après coup.
export function calibrationStaleness({ environment }: ValidityRecord, current: CalibrationInputs): string | undefined {
  const { files, digest } = environment.calibrationInputs ?? {};
  if (files === undefined || digest === undefined) return "it records no calibration inputs";
  if (environment.worktree !== "clean") return `it was made on a worktree that is not clean (${String(environment.worktree)})`;
  if (inputsDigest(files) !== digest) return "its inputs digest is not the one of the files it lists";
  const differing = differingInputs(files, current.files);
  return differing.length === 0 ? undefined : `its inputs differ from this copy: ${differing.join(", ")}`;
}

// Les limites d'un étalonnage valent pour sa plateforme de construction
// (#179) : pourquoi il ne vaut pas pour celle de la mesure. La machine
// elle-même (CPU, mémoire, noyau, image du runner) ne périme rien.
export function platformStaleness(calibration: BuildPlatform | undefined, measure: BuildPlatform): string | undefined {
  if (calibration?.os === measure.os && calibration.arch === measure.arch) return undefined;
  const recorded = calibration === undefined ? "it records no build platform" : `its build platform is ${calibration.os}/${calibration.arch}`;
  return `${recorded}, the one of this measure is ${measure.os}/${measure.arch}`;
}

// Résultat que les mesures appliquent, parmi les étalonnages faits en CI,
// l'environnement des mesures comptées : le plus récent des valables pour la
// copie ; à défaut le plus récent, périmé (une mesure prévue pour compter le
// refuse, un diagnostic le dit). Un étalonnage local sert à la mise au
// point : il n'est jamais choisi, même plus récent.
export function chooseCalibration<R extends CalibrationIdentity & ValidityRecord>(files: readonly CalibrationFile<R>[], current: CalibrationInputs): CalibrationFile<R> | undefined {
  const inCi = files.filter(({ record }) => record.environment.ciRun !== undefined);
  const valid = inCi.filter(({ record }) => calibrationStaleness(record, current) === undefined);
  return (valid.length > 0 ? valid : inCi).reduce<CalibrationFile<R> | undefined>((latest, entry) => (latest === undefined || entry.record.calibratedAt > latest.record.calibratedAt ? entry : latest), undefined);
}
