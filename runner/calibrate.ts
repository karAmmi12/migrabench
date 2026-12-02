// Étalonnage (spec de l'étape 3, « Candidat d'étalonnage ») : un seul point
// d'entrée, calibrateCandidate, sur lequel `migrabench calibrate` est une
// commande mince. Il mesure plusieurs fois le candidat d'étalonnage, sous le
// plafond de sécurité et sans autre délai, comme une mesure le construirait
// et le démarrerait, et relève à chaque fois la durée de construction, la
// durée jusqu'à la disponibilité, le pic de mémoire et l'usage de CPU de
// chaque phase, jusqu'à la disponibilité. Puis, sous la charge de l'oracle et
// des portes (#100), il mesure le candidat comme un candidat, sans qu'il ait
// à réussir l'oracle, et relève le pic de mémoire et de CPU de tous ses
// conteneurs : les limites du démarrage en sortent.
//
// En CI, le résultat va dans results/calibration/, pour être versionné ;
// ailleurs, dans results/diagnostic/calibration/, ignoré par Git et jamais
// appliqué à une mesure (runner/calibration.ts, chooseCalibration).
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join, relative } from "node:path";
import { browserVersions } from "../oracle/browser-versions.ts";
import { ciRunOf, resultFileName } from "../oracle/ci-run.ts";
import { recreateStack, stackImages } from "../oracle/execute.ts";
import type { StackContextDigests } from "../oracle/stack-images.ts";
import { GIT_STATUS_ARGS, worktreeState } from "../oracle/worktree.ts";
import { newBrowserToken } from "../shared/browser-token.ts";
import { citedFileSha256 as digestOf } from "../shared/digest.ts";
import { spawnCommand, stdoutOf } from "../shared/process.ts";
import { ARTIFACTS_DIR_FROM_ROOT, readBenchEnv, ROOT } from "../shared/root.ts";
import { buildCandidate } from "./build.ts";
import { CALIBRATION_READINGS, type CalibrationReading, calibrationSummary, DECLARED_MULTIPLES, readingValues, UNDER_LOAD_READINGS, type UnderLoadMeasure, underLoadValues } from "./calibration.ts";
import { contentDigest } from "./candidate-content.ts";
import {
  buildRuntimeImage,
  CANDIDATE_BASE_URL,
  CANDIDATE_PORT,
  candidateContainer,
  candidateFiles,
  candidateService,
  copyCandidate,
  RUNTIME_IMAGE,
  startCandidate,
  stopCandidate,
  waitUntilReady,
} from "./candidate-runtime.ts";
import { containerUser } from "./container-user.ts";
import { contractPhase } from "./contract-phase.ts";
import { measureLimits, SAFETY_CAP } from "./limits.ts";
import { measureForCalibration } from "./measure.ts";
import { CALIBRATION_DIR_FROM_ROOT, LOCAL_CALIBRATION_DIR_FROM_ROOT } from "./paths.ts";
import { cgroupUsage, type ResourceUsage } from "./resource-usage.ts";

export const CALIBRATION_CANDIDATE = "fixtures/calibration-candidate";
// Format 2 (#100) : relevés sous charge et limites du démarrage. Un résultat
// de format 1 se relit toujours : sans limites du démarrage, une mesure
// reprend celles de la construction, à titre provisoire (runner/limits.ts).
export const CALIBRATION_FORMAT = 2;

export interface CalibrateOptions {
  // Prise du verrou du banc, que tient `migrabench calibrate` : citée par les
  // mesures sous charge.
  lockTakenAt: string;
  // Nombre de relevés ; défaut : les paramètres déclarés du banc.
  readings?: number;
  underLoadReadings?: number;
}

export async function calibrateCandidate({ lockTakenAt, readings = CALIBRATION_READINGS, underLoadReadings = UNDER_LOAD_READINGS }: CalibrateOptions): Promise<{ resultFile: string }> {
  const calibratedAt = new Date();
  const ciRun = ciRunOf(process.env);
  const benchCommit = await stdoutOf("git", ["rev-parse", "HEAD"]);
  const worktree = worktreeState((await spawnCommand("git", [...GIT_STATUS_ARGS])).stdout);
  const name = resultFileName(calibratedAt, benchCommit, ciRun);
  const id = `calibration-${name.replace(/\.json$/, "")}`;
  const resultFile = join(ROOT, ciRun === undefined ? LOCAL_CALIBRATION_DIR_FROM_ROOT : CALIBRATION_DIR_FROM_ROOT, name);
  const artifacts = `${ARTIFACTS_DIR_FROM_ROOT}/${id}`;

  const candidateDir = join(ROOT, CALIBRATION_CANDIDATE);
  const { files, defects } = await candidateFiles(candidateDir);
  // Le même contrat qu'une mesure (runner/contract-phase.ts) : le candidat
  // d'étalonnage doit être un candidat valide.
  const contract = await contractPhase(candidateDir, defects);
  if (contract.outcome !== "ok") throw new Error(`The calibration candidate breaks the contract: ${contract.outcome}: ${contract.detail}`);
  const { contract: version, build: buildCommand, start: startCommand } = contract.candidate;
  if (version === undefined || startCommand === undefined) throw new Error("A valid contract declares its version and start");
  const runtimeImage = await buildRuntimeImage();
  const user = containerUser(process.getuid?.(), process.getgid?.());
  // Sans autre délai que le plafond de sécurité.
  const { limits, record: limitsRecord } = measureLimits({ safetyCap: SAFETY_CAP });

  const recorded = [];
  // Empreintes des contextes de la pile, vérifiées à chaque recréation (#102).
  let imageContexts: StackContextDigests | undefined;
  // Jeton du navigateur de l'étalonnage, passé à chaque recréation de la pile :
  // les versions du navigateur sont relevées avec lui (#160).
  const browserToken = newBrowserToken();
  for (let reading = 1; reading <= readings; reading++) {
    console.log(`Calibration reading ${reading}/${readings}`);
    const rawDir = join(ROOT, artifacts, `reading-${reading}`);
    const copyDir = join(rawDir, "candidate");
    await mkdir(rawDir, { recursive: true });
    await copyCandidate(candidateDir, files, copyDir);
    const startedAt = new Date().toISOString();

    const build = await buildCandidate({ measureId: `${id}-${reading}`, image: RUNTIME_IMAGE, user, rawDir, copyDir, build: buildCommand, limits, collectUsage: true });
    if (build.outcome.outcome !== "ok") throw new Error(`Calibration reading ${reading}: ${build.outcome.outcome}: ${build.outcome.detail}`);

    // Pile recréée comme pour une mesure, puis le candidat démarré seul.
    const service = await candidateService({ rawDir, copyDir, user, start: startCommand, limits });
    imageContexts = await recreateStack(randomBytes(32).toString("hex"), { browserToken });
    let start: CalibrationReading["start"];
    try {
      await startCandidate(service);
      const upAt = Date.now();
      const outcome = await waitUntilReady(service, limits.readyTimeoutMs);
      const readyMs = Date.now() - upAt;
      if (outcome !== "ok") throw new Error(`Calibration reading ${reading}: ${outcome}`);
      start = { readyMs, ...(await runningUsage(await candidateContainer(service))) };
    } finally {
      await stopCandidate(service);
    }

    const measured: CalibrationReading = {
      build: { durationMs: build.durationMs, steps: build.steps.map(({ step, durationMs, usage }) => ({ step, durationMs, ...usage! })) },
      start,
    };
    recorded.push({
      reading,
      startedAt,
      ...measured,
      values: readingValues(measured),
      composeOverride: service.composeOverride,
      raw: { ...build.raw, "start.log": await digestOf(service.startLog) },
    });
  }

  // Versions du navigateur relevées avant les relevés sous charge : chaque
  // mesure recrée la pile avec son propre jeton du navigateur.
  const browser = await browserVersions(browserToken);

  // Sous la charge de l'oracle et des portes (#100) : chaque relevé est une
  // mesure de diagnostic entière, sous le plafond de sécurité.
  const underLoad = [];
  for (let reading = 1; reading <= underLoadReadings; reading++) {
    console.log(`Calibration reading under load ${reading}/${underLoadReadings}`);
    const { measureDir } = await measureForCalibration({ candidate: CALIBRATION_CANDIDATE, lockTakenAt });
    const measureFile = join(measureDir, "measure.json");
    const measured = JSON.parse(await readFile(measureFile, "utf8")) as UnderLoadMeasure & { measureId?: unknown; gateTimings?: unknown; gates?: { gate: string; name: string; outcome: string }[] };
    if (typeof measured.measureId !== "string") throw new Error(`${measureFile} has no measureId`);
    underLoad.push({
      reading,
      measureId: measured.measureId,
      measure: { file: relative(ROOT, measureFile), digest: await digestOf(measureFile) },
      values: underLoadValues(measured),
      candidateUsage: measured.candidateUsage,
      gateTimings: measured.gateTimings,
      // Issue de chaque résultat de porte, pour information : le candidat
      // d'étalonnage n'a pas à les réussir.
      gates: (measured.gates ?? []).map(({ gate, name, outcome }) => ({ gate, name, outcome })),
    });
  }

  // La limite de CPU est bornée au nombre de CPU de la machine d'étalonnage.
  const host = await machine();
  const summary = calibrationSummary(
    recorded.map(({ values }) => values),
    DECLARED_MULTIPLES,
    host.cpus,
    underLoad.map(({ values }) => values),
  );
  const env = await readBenchEnv();
  const record = {
    format: CALIBRATION_FORMAT,
    calibratedAt: calibratedAt.toISOString(),
    candidate: { path: CALIBRATION_CANDIDATE, contentDigest: contentDigest(files), contract: version, ...(buildCommand === undefined ? {} : { build: buildCommand }), start: startCommand },
    environment: {
      benchCommit,
      worktree,
      node: process.version,
      ...browser,
      images: await stackImages(),
      imageContexts,
      frozenDate: env.FROZEN_DATE ?? null,
      baseUrl: CANDIDATE_BASE_URL,
      artifacts,
      ...(ciRun === undefined ? {} : { ciRun }),
      runtimeImage,
      containerUser: user,
      port: CANDIDATE_PORT,
      limits: limitsRecord,
      machine: host,
    },
    multiples: DECLARED_MULTIPLES,
    readings: recorded,
    underLoadReadings: underLoad,
    ...(summary.underLoad === undefined ? {} : { underLoad: summary.underLoad }),
    minimum: summary.minimum,
    maximum: summary.maximum,
    limits: summary.limits,
  };
  await mkdir(join(resultFile, ".."), { recursive: true });
  await writeFile(resultFile, `${JSON.stringify(record, null, 2)}\n`);
  return { resultFile: relative(ROOT, resultFile) };
}

// Ressources du conteneur du candidat depuis son démarrage, lues dans son
// cgroup v2 au moment où il devient disponible.
async function runningUsage(container: string): Promise<ResourceUsage> {
  const read = async (file: string) => {
    const { code, stdout } = await spawnCommand("docker", ["exec", container, "cat", `/sys/fs/cgroup/${file}`], { allowFailure: true });
    return code === 0 ? stdout : undefined;
  };
  const [memoryPeak, cpuStat] = [await read("memory.peak"), await read("cpu.stat")];
  return cgroupUsage({ memoryPeak, cpuStat });
}

// Machine de l'étalonnage : l'hôte, le démon Docker qui exécute les
// conteneurs et, en CI, l'image du runner GitHub.
async function machine() {
  const docker = JSON.parse(await stdoutOf("docker", ["info", "--format", "{{json .}}"])) as Record<string, unknown>;
  const runner = Object.fromEntries(
    (["RUNNER_OS", "RUNNER_ARCH", "ImageOS", "ImageVersion"] as const).flatMap((key) => (process.env[key] === undefined ? [] : [[key, process.env[key]]])),
  );
  return {
    platform: platform(),
    release: release(),
    arch: arch(),
    cpus: cpus().length,
    cpuModel: cpus()[0]?.model ?? null,
    memoryBytes: totalmem(),
    docker: {
      serverVersion: docker.ServerVersion,
      operatingSystem: docker.OperatingSystem,
      kernelVersion: docker.KernelVersion,
      cgroupVersion: docker.CgroupVersion,
      cpus: docker.NCPU,
      memoryBytes: docker.MemTotal,
    },
    ...(Object.keys(runner).length === 0 ? {} : { runner }),
  };
}
