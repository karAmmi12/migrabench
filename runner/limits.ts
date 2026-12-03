// Délais et limites appliqués au candidat (spec de l'étape 3, « Candidat
// d'étalonnage »), enregistrés dans `environment.limits`.
//
// Tant qu'aucun résultat d'étalonnage de CI n'est versionné, le runner
// applique le plafond de sécurité ci-dessous et le marque provisoire. Ces
// valeurs sont des paramètres déclarés du banc, pas des mesures : elles
// bornent un candidat qui ne termine pas ou qui épuise la machine.
// `migrabench calibrate` mesure sous ce même plafond, sans autre délai.
import type { Multiples } from "./calibration.ts";
import type { BuildPlatform } from "./candidate-runtime.ts";

const GIB = 1024 ** 3;

export const SAFETY_CAP: Readonly<Limits> = {
  // Délai global de la construction : téléchargement, `npm ci` et `build`.
  buildTimeoutMs: 10 * 60_000,
  // Délai entre le démarrage du candidat et sa première réponse HTTP.
  readyTimeoutMs: 60_000,
  // Limites de chaque conteneur de la construction.
  buildMemoryBytes: 4 * GIB,
  buildCpus: 2,
};

export interface Limits {
  buildTimeoutMs: number;
  readyTimeoutMs: number;
  buildMemoryBytes: number;
  buildCpus: number;
  // Limites du démarrage sous la charge de l'oracle et des portes (#100),
  // présentes seulement dans un étalonnage de format 2 : sans elles, le
  // démarrage reprend les limites de la construction, à titre provisoire.
  startMemoryBytes?: number;
  startCpus?: number;
  startBound?: StartBound;
}

// Ce qui a fixé chaque limite du démarrage (runner/calibration.ts) : le pic
// sous charge × multiple, la limite de la construction (plancher, décision de
// Karim du 02/12) ou, pour le CPU, le nombre de CPU de la machine (plafond).
export interface StartBound {
  memory: "under-load" | "build-limits";
  cpus: "under-load" | "build-limits" | "machine-cpus";
}

// Résultat d'étalonnage appliqué à une mesure : son chemin depuis la racine
// du dépôt, son empreinte, ses multiples et les limites qui en sortent, et sa
// validité pour la copie du dépôt (#113, runner/calibration.ts).
export interface AppliedCalibration {
  file: string;
  digest: string;
  multiples: Multiples;
  limits: Limits;
  // Empreinte des entrées que l'étalonnage déclare, absente avant #113.
  calibrationInputsDigest?: string;
  // Empreinte des entrées de la copie du dépôt qui mesure.
  measureInputsDigest: string;
  // Pourquoi il est périmé ; absent s'il est valable.
  stale?: string;
  // Plateforme de construction de l'étalonnage (#179).
  buildPlatform?: BuildPlatform;
}

// L'étalonnage cité dans `environment.limits.calibration`.
export interface CalibrationCitation {
  file: string;
  digest: string;
  valid: boolean;
  calibrationInputsDigest?: string;
  measureInputsDigest: string;
  stale?: string;
}

function citationOf({ file, digest, calibrationInputsDigest, measureInputsDigest, stale }: AppliedCalibration): CalibrationCitation {
  return {
    file,
    digest,
    valid: stale === undefined,
    ...(calibrationInputsDigest === undefined ? {} : { calibrationInputsDigest }),
    measureInputsDigest,
    ...(stale === undefined ? {} : { stale }),
  };
}

// Péremption relevée en cours de préparation (plateforme de construction),
// ajoutée à la citation déjà faite.
export function markStale(citation: CalibrationCitation, reason: string): void {
  citation.valid = false;
  citation.stale = citation.stale === undefined ? reason : `${citation.stale}; ${reason}`;
}

export interface MeasureLimitsInput {
  safetyCap: Limits;
  // Absent tant qu'aucun étalonnage de CI n'est versionné.
  calibration?: AppliedCalibration | undefined;
  // Plafond des délais imposé par `--timeout-cap-ms`, pour une mesure de
  // diagnostic seulement (une mesure prévue pour compter le refuse). Il ne
  // peut que réduire les délais, et il est enregistré comme valeur imposée. Il
  // sert à mesurer un candidat qui ne termine pas sans attendre tout le délai.
  timeoutCapMs?: number | undefined;
}

// Délais et limites appliqués à une mesure, et leur forme enregistrée dans
// `environment.limits` : les valeurs appliquées et leur source. Avec un
// étalonnage, le résultat cité par son empreinte et ses multiples ; sans
// étalonnage, le plafond de sécurité, marqué provisoire.
export function measureLimits({ safetyCap, calibration, timeoutCapMs }: MeasureLimitsInput) {
  const base = calibration?.limits ?? safetyCap;
  const source =
    calibration === undefined
      ? { provisional: true, source: "safety-cap" }
      : { provisional: false, source: "calibration", calibration: citationOf(calibration), multiples: calibration.multiples };
  if (timeoutCapMs === undefined) return { limits: base, record: { ...source, ...buildFields(base), start: startRecord(base) } };
  if (!Number.isInteger(timeoutCapMs) || timeoutCapMs <= 0) {
    throw new Error("--timeout-cap-ms must be a positive whole number of milliseconds");
  }
  const longest = Math.max(base.buildTimeoutMs, base.readyTimeoutMs);
  if (timeoutCapMs > longest) throw new Error(`--timeout-cap-ms only lowers the timeouts: at most ${longest}`);
  const limits: Limits = {
    ...base,
    buildTimeoutMs: Math.min(base.buildTimeoutMs, timeoutCapMs),
    readyTimeoutMs: Math.min(base.readyTimeoutMs, timeoutCapMs),
  };
  return { limits, record: { ...source, ...buildFields(limits), imposedTimeoutCapMs: timeoutCapMs, start: startRecord(limits) } };
}

// Délais et limites de la construction, sans celles du démarrage, enregistrées
// à part (`start`).
function buildFields({ buildTimeoutMs, readyTimeoutMs, buildMemoryBytes, buildCpus }: Limits) {
  return { buildTimeoutMs, readyTimeoutMs, buildMemoryBytes, buildCpus };
}

// Nombre de processus du service `candidate`, paramètre déclaré du banc : il
// borne un candidat qui se multiplie, sans gêner un serveur Node.
export const START_PIDS = 256;

// Limites du service `candidate` au démarrage (précisé par #66).
export interface StartLimits {
  memoryBytes: number;
  cpus: number;
  pids: number;
}

// Celles de l'étalonnage sous la charge de l'oracle et des portes (#100). Un
// étalonnage de format 1 n'en a pas : mémoire et CPU reprennent alors ceux de
// la construction, limite provisoire de conception (#66), pas un relevé.
export function startLimits({ buildMemoryBytes, buildCpus, startMemoryBytes, startCpus }: Limits): StartLimits {
  return { memoryBytes: startMemoryBytes ?? buildMemoryBytes, cpus: startCpus ?? buildCpus, pids: START_PIDS };
}

function startRecord(limits: Limits) {
  if (limits.startMemoryBytes === undefined || limits.startCpus === undefined) return { provisional: true, source: "build-limits", ...startLimits(limits) };
  return { provisional: false, source: "calibration", ...(limits.startBound === undefined ? {} : { bound: limits.startBound }), ...startLimits(limits) };
}

// Garde-fou d'une mesure : Docker refuse un `--cpus` supérieur au nombre de CPU
// de sa machine (code 125). Une limite que la machine qui mesure ne peut pas
// appliquer est une erreur du banc, jamais un échec du candidat : la mesure
// s'arrête avant `npm ci`, en `runner-error-before-candidate`, avec cette
// preuve. `machineCpus` : le nombre de CPU vu par Docker (`docker info`).
// Le démarrage a sa propre limite de CPU (#100) : la plus haute des deux compte.
export function cpuShortfall(limits: Limits, machineCpus: number): string | undefined {
  const cpus = Math.max(limits.buildCpus, limits.startCpus ?? 0);
  if (cpus <= machineCpus) return undefined;
  return `The applied CPU limit (${cpus}) exceeds the ${machineCpus} CPUs of the machine that measures: docker would refuse --cpus ${cpus}`;
}
