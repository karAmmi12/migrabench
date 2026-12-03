// Étalonnage réparti sur plusieurs machines (#89, spec de l'étape 3, « Relevés
// sur plusieurs machines ») : les relevés viennent de plusieurs jobs de CI, un
// par partie ; l'assemblage les réunit en un résultat, ou refuse. Un résultat
// incomplet, mêlé de deux tentatives ou de deux états du banc n'existe pas.
// Fonctions pures, sans pile ni Git.
import { isDeepStrictEqual } from "node:util";
import type { CiRun } from "../oracle/ci-run.ts";
import {
  CALIBRATION_READINGS,
  type CalibrationReading,
  type CalibrationSummary,
  calibrationSummary,
  type Multiples,
  type ReadingValues,
  readingValues,
  UNDER_LOAD_READINGS,
  type UnderLoadValues,
} from "./calibration.ts";

// Format 3 (#89) : relevés de plusieurs machines. Les formats 1 et 2, d'une
// seule machine, se relisent toujours.
export const CALIBRATION_FORMAT = 3;

export interface CalibrationPlan {
  parts: number;
  readingsPerPart: number;
  // Sur l'ensemble des parties.
  underLoadReadings: number;
}

// Plan déclaré du banc, paramètre du format 3 (décidé pour #89) : le seul qu'un
// résultat de CI peut avoir. Le changer demande un nouveau format, sans quoi
// les résultats versionnés seraient refusés.
export const CALIBRATION_PLAN: Readonly<CalibrationPlan> = { parts: 5, readingsPerPart: CALIBRATION_READINGS, underLoadReadings: UNDER_LOAD_READINGS };

// Relevés sous charge répartis un par un sur les premières parties.
export function underLoadReadingsOfPart({ parts, underLoadReadings }: CalibrationPlan, part: number): number {
  return Math.floor(underLoadReadings / parts) + (part <= underLoadReadings % parts ? 1 : 0);
}

// Machine d'un job : l'hôte et le démon Docker qui exécute les conteneurs.
export interface Machine {
  cpus: number;
  docker: { cpus?: unknown } & Record<string, unknown>;
  [field: string]: unknown;
}

export type PartReading = CalibrationReading & { reading: number; values: ReadingValues } & Record<string, unknown>;
export type PartUnderLoadReading = { reading: number; values: UnderLoadValues } & Record<string, unknown>;

// Ce qu'un job de la matrice écrit. Il n'a pas la forme d'un résultat : ni
// maximum ni limites, et jamais sous results/calibration/.
export interface CalibrationPart {
  // Format de la partie : ce champ la distingue d'un résultat, qui a `format`.
  partFormat: number;
  part: number;
  plan: CalibrationPlan;
  calibratedAt: string;
  candidate: Record<string, unknown> & { contentDigest: string };
  environment: Record<string, unknown> & { machine: Machine; ciRun?: CiRun };
  multiples: Multiples;
  readings: PartReading[];
  underLoadReadings: PartUnderLoadReading[];
}

// Ce qui doit être le même dans toutes les parties : ce qui décide des relevés.
const SHARED_ENVIRONMENT = ["benchCommit", "worktree", "calibrationInputs", "node", "chromium", "playwright", "browserImage", "frozenDate", "baseUrl", "port", "buildPlatform", "limits"] as const;
// Ce que chaque partie garde en propre : les images construites sur place
// changent à chaque construction (#113), et le dossier des bruts est le sien.
const OWN_ENVIRONMENT = ["ciRun", "images", "imageContexts", "runtimeImage", "containerUser", "artifacts"] as const;

export interface AssembledCalibration extends CalibrationSummary {
  format: number;
  calibratedAt: string;
  candidate: CalibrationPart["candidate"];
  environment: Record<string, unknown> & { machines: (Machine & { part: number })[]; ciRun?: CiRun };
  plan: CalibrationPlan;
  parts: (Record<string, unknown> & { part: number; calibratedAt: string; ciRun?: CiRun })[];
  multiples: Multiples;
  readings: (PartReading & { part: number })[];
  underLoadReadings: (PartUnderLoadReading & { part: number })[];
}

type Unsummarized = Omit<AssembledCalibration, keyof CalibrationSummary>;

// `ciRun` : l'exécution de CI qui assemble, absente hors CI. Les parties sont
// les siennes, de la même tentative : « Re-run failed jobs » mélangerait des
// tirages de deux tentatives, et des artefacts téléchargés ne se réunissent
// pas à la main.
export function assembleCalibration(parts: readonly CalibrationPart[], ciRun: CiRun | undefined): AssembledCalibration {
  return assemble(parts, ciRun, ciRun !== undefined);
}

// Étalonnage entier d'une seule machine (sans `--part`), en CI aussi : sa seule
// partie fait le résultat. Il n'est pas versionnable : le plan déclaré et
// l'arbre propre n'y sont pas exigés ici, et le contrôle des résultats
// versionnés le refuse.
export function assembleSingleMachine(part: CalibrationPart): AssembledCalibration {
  return assemble([part], part.environment.ciRun, false);
}

function assemble(parts: readonly CalibrationPart[], ciRun: CiRun | undefined, versionable: boolean): AssembledCalibration {
  const sorted = parts.toSorted((a, b) => a.part - b.part);
  const [first] = sorted;
  if (first === undefined) throw new Error("no calibration part to assemble");
  if (first.partFormat !== CALIBRATION_FORMAT) throw new Error(`Part ${first.part} is not a calibration part of format ${CALIBRATION_FORMAT}`);
  const differences = sorted.slice(1).flatMap((part) => differingFields(first, part).map((field) => `part ${part.part} differs from part ${first.part} on ${field}`));
  if (differences.length > 0) throw new Error(differences.join("; "));

  const result = merge(sorted, ciRun);
  const defects = [...shapeDefects(result, versionable), ...readingDefects(result)];
  if (defects.length > 0) throw new Error(defects.join("; "));
  return { ...result, ...summaryOf(result) };
}

// Ce qui dément un résultat versionné, vide sinon : parties ou relevés qui
// manquent, tentatives mêlées, valeurs, maxima ou limites qui ne se
// recalculent pas depuis les relevés. Les formats 1 et 2, d'une seule machine,
// n'ont rien à dire ici (le contrôle des résultats versionnés en fixe la
// liste). Une partie, sans `format`, n'est pas un résultat.
export function calibrationDefects(record: object): string[] {
  const result = record as AssembledCalibration;
  if (result.format === 1 || result.format === 2) return [];
  if (result.format !== CALIBRATION_FORMAT) return [`not a calibration result: format ${JSON.stringify(result.format)}`];
  const defects = [...shapeDefects(result, result.environment.ciRun !== undefined), ...readingDefects(result)];
  if (defects.length > 0) return defects;
  const summary = summaryOf(result);
  return (["minimum", "maximum", "underLoad", "limits"] as const).filter((field) => !isDeepStrictEqual(result[field], summary[field])).map((field) => `${field} cannot be recomputed from the readings`);
}

// Les valeurs de chaque relevé sortent de ce qu'il a relevé : sa construction
// et son démarrage, ou, sous charge, les pics du candidat de sa mesure, les
// seuls qui fixent des limites.
function readingDefects({ readings, underLoadReadings }: Unsummarized): string[] {
  const edited = readings.flatMap((reading) =>
    isDeepStrictEqual(readingValues(reading), reading.values) ? [] : [`the values of reading ${reading.part}.${reading.reading} are not those of its build and start`],
  );
  const peaks = underLoadReadings.flatMap(({ part, reading, values, candidateUsage }) => {
    const usage = candidateUsage as Partial<UnderLoadValues> | undefined;
    return usage?.peakMemoryBytes === values.peakMemoryBytes && usage.peakCpus === values.peakCpus ? [] : [`the peaks of reading under load ${part}.${reading} are not those of its candidate usage`];
  });
  return [...edited, ...peaks];
}

function differingFields(a: CalibrationPart, b: CalibrationPart): string[] {
  const fields: [string, (part: CalibrationPart) => unknown][] = [
    ["partFormat", (part) => part.partFormat],
    ["plan", (part) => part.plan],
    ["candidate", (part) => part.candidate],
    ["multiples", (part) => part.multiples],
    ...SHARED_ENVIRONMENT.map((key): [string, (part: CalibrationPart) => unknown] => [key, (part) => part.environment[key]]),
  ];
  // Un champ que l'assemblage ne connaît pas disparaîtrait du résultat sans
  // avoir été comparé : il est refusé.
  const known: readonly string[] = [...SHARED_ENVIRONMENT, ...OWN_ENVIRONMENT, "machine"];
  const unknown = Object.keys(b.environment).filter((key) => !known.includes(key));
  return [...fields.filter(([, read]) => !isDeepStrictEqual(read(a), read(b))).map(([name]) => name), ...unknown.map((key) => `environment.${key}`)];
}

function merge(parts: readonly CalibrationPart[], ciRun: CiRun | undefined): Unsummarized {
  const first = parts[0]!;
  const shared = Object.fromEntries(SHARED_ENVIRONMENT.flatMap((key) => (first.environment[key] === undefined ? [] : [[key, first.environment[key]]])));
  return {
    format: CALIBRATION_FORMAT,
    calibratedAt: parts.map((part) => part.calibratedAt).toSorted()[0]!,
    candidate: first.candidate,
    environment: { ...shared, ...(ciRun === undefined ? {} : { ciRun }), machines: parts.map(({ part, environment }) => ({ part, ...environment.machine })) },
    plan: first.plan,
    parts: parts.map(({ part, calibratedAt, environment }) => ({
      part,
      calibratedAt,
      ...Object.fromEntries(OWN_ENVIRONMENT.flatMap((key) => (environment[key] === undefined ? [] : [[key, environment[key]]]))),
    })),
    multiples: first.multiples,
    readings: parts.flatMap(({ part, readings }) => readings.map((reading) => ({ part, ...reading }))),
    underLoadReadings: parts.flatMap(({ part, underLoadReadings }) => underLoadReadings.map((reading) => ({ part, ...reading }))),
  };
}

function shapeDefects(result: Unsummarized, versionable: boolean): string[] {
  const { plan, parts, environment, readings, underLoadReadings } = result;
  const { ciRun } = environment;
  const defects: string[] = [];
  if (versionable) {
    if (environment["worktree"] !== "clean") defects.push(`the worktree is ${JSON.stringify(environment["worktree"])}, a calibration of CI needs a clean one`);
    if (!isDeepStrictEqual(plan, CALIBRATION_PLAN)) defects.push(`the plan ${JSON.stringify(plan)} is not the declared plan ${JSON.stringify(CALIBRATION_PLAN)}`);
  }
  const numbers = Array.from({ length: plan.parts }, (_, index) => index + 1);
  const count = (list: readonly { part: number }[], part: number) => list.filter((entry) => entry.part === part).length;
  const missing = numbers.filter((part) => count(parts, part) === 0);
  if (missing.length > 0) defects.push(`parts ${missing.join(", ")} missing, ${plan.parts} planned`);
  for (const { part, ciRun: theirs } of parts) {
    if (!numbers.includes(part)) defects.push(`part ${part} is not one of the ${plan.parts} planned`);
    if (theirs?.runId !== ciRun?.runId || theirs?.attempt !== ciRun?.attempt) {
      defects.push(`part ${part} is of ${describeRun(theirs)}, the assembly of ${ciRun === undefined ? "no CI run" : `${ciRun.runId} attempt ${ciRun.attempt}`}`);
    }
  }
  for (const part of numbers) {
    const times = count(parts, part);
    if (times === 0) continue;
    if (times > 1) {
      defects.push(`part ${part} appears ${times} times`);
      continue;
    }
    defects.push(...numberingDefects(part, "readings", readings, plan.readingsPerPart));
    defects.push(...numberingDefects(part, "readings under load", underLoadReadings, underLoadReadingsOfPart(plan, part)));
  }
  for (const { part } of [...readings, ...underLoadReadings]) {
    if (!numbers.includes(part)) defects.push(`a reading is of part ${part}, not one of the ${plan.parts} planned`);
  }
  if (!isDeepStrictEqual(environment.machines?.map(({ part }) => part), parts.map(({ part }) => part))) defects.push("the machines are not one per part");
  return defects;
}

// Les relevés d'une partie sont ceux prévus, numérotés de 1 à leur nombre : un
// relevé copié à la place d'un autre en laisse manquer un.
function numberingDefects(part: number, what: string, list: readonly { part: number; reading: number }[], planned: number): string[] {
  const numbers = list.filter((entry) => entry.part === part).map((entry) => entry.reading);
  if (numbers.length !== planned) return [`part ${part} has ${numbers.length} ${what}, ${planned} planned`];
  if (numbers.toSorted((a, b) => a - b).every((number, index) => number === index + 1)) return [];
  return [`part ${part} has ${what} ${numbers.join(", ")}, where 1 to ${planned} are planned`];
}

function describeRun(ciRun: CiRun | undefined): string {
  return ciRun === undefined ? "no CI run" : `CI run ${ciRun.runId} attempt ${ciRun.attempt}`;
}

// La borne de CPU est le minimum des machines (#89, cas 7, décision de
// Karim) : une limite que toute machine relevée sait appliquer donne les mêmes
// ressources à chaque mesure. Le maximum rendrait invalide une mesure tombée
// sur la plus petite (runner/limits.ts, cpuShortfall).
function summaryOf(result: Unsummarized): CalibrationSummary {
  const cpus = result.environment.machines.flatMap(({ cpus, docker }) => (typeof docker.cpus === "number" ? [cpus, docker.cpus] : [cpus]));
  return calibrationSummary(result.readings.map(({ values }) => values), result.multiples, Math.min(...cpus), result.underLoadReadings.map(({ values }) => values));
}
