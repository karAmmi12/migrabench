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
// Plusieurs machines (#89, runner/calibration-assembly.ts) : en CI, chaque job
// de la matrice fait une partie (`--part`), écrite sous
// results/diagnostic/calibration-parts/, et `assembleCalibrationParts` les
// réunit dans results/calibration/, pour être versionné. Sans `--part`,
// l'étalonnage se fait sur une seule machine et va dans
// results/diagnostic/calibration/, ignoré par Git et jamais appliqué à une
// mesure (runner/calibration.ts, chooseCalibration), même en CI.
//
// Interruption (#108, comme la mesure, #71) : sur SIGINT ou SIGTERM, quel que
// soit le relevé ou l'étape, les commandes en cours reçoivent le signal et
// aucune autre ne démarre, les conteneurs de la construction du relevé en cours
// et le service `candidate` sont supprimés, et calibrateCandidate lève
// CalibrationInterrupted. AUCUN résultat d'étalonnage n'est écrit : un
// étalonnage incomplet ne doit jamais pouvoir être appliqué à une mesure
// (runner/calibration.ts, chooseCalibration). Les bruts restent, avec un
// `interrupted.json` à la racine de leur dossier. Même échéance que la mesure
// (runner/interruption.ts) : tout est rangé et le processus sorti au plus
// 5 000 ms après le premier signal ; un second signal abrège le rangement.
import { randomBytes } from "node:crypto";
import { renameSync, rmSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join, relative } from "node:path";
import { browserVersions } from "../oracle/browser-versions.ts";
import { type CiRun, ciRunOf, resultFileName } from "../oracle/ci-run.ts";
import { recreateStack, stackImages } from "../oracle/execute.ts";
import type { StackContextDigests } from "../oracle/stack-images.ts";
import { GIT_STATUS_ARGS, worktreeState } from "../oracle/worktree.ts";
import { newBrowserToken } from "../shared/browser-token.ts";
import { citedFileSha256 as digestOf } from "../shared/digest.ts";
import { interruptibleCommands, spawnCommand, stdoutOf } from "../shared/process.ts";
import { ARTIFACTS_DIR_FROM_ROOT, readBenchEnv, ROOT } from "../shared/root.ts";
import { buildCandidate, removeBuildContainers } from "./build.ts";
import { type CalibrationReading, DECLARED_MULTIPLES, readingValues, type UnderLoadMeasure, underLoadValues } from "./calibration.ts";
import { assembleCalibration, assembleSingleMachine, CALIBRATION_FORMAT, CALIBRATION_PLAN, type CalibrationPart, type CalibrationPlan, underLoadReadingsOfPart } from "./calibration-assembly.ts";
import { calibrationInputs } from "./calibration-inputs.ts";
import { contentDigest } from "./candidate-content.ts";
import {
  buildRuntimeImage,
  CANDIDATE_BASE_URL,
  CANDIDATE_PORT,
  candidateContainer,
  candidateFiles,
  type CandidateService,
  candidateService,
  copyCandidate,
  removeCandidate,
  RUNTIME_IMAGE,
  runtimePlatform,
  startCandidate,
  stopCandidate,
  waitUntilReady,
} from "./candidate-runtime.ts";
import { containerUser } from "./container-user.ts";
import { contractPhase } from "./contract-phase.ts";
import { measureLimits, SAFETY_CAP } from "./limits.ts";
import { INTERRUPTED_WORK_GRACE_MS, type Interruption, watchInterruption } from "./interruption.ts";
import { measureForCalibration } from "./measure.ts";
import { CALIBRATION_DIR_FROM_ROOT, CALIBRATION_PARTS_DIR_FROM_ROOT, LOCAL_CALIBRATION_DIR_FROM_ROOT } from "./paths.ts";
import { cgroupUsage, type ResourceUsage } from "./resource-usage.ts";

export const CALIBRATION_CANDIDATE = "fixtures/calibration-candidate";

export interface CalibrateOptions {
  // Prise du verrou du banc, que tient `migrabench calibrate` : citée par les
  // mesures sous charge.
  lockTakenAt: string;
  // Partie du plan déclaré à faire (#89), de 1 à CALIBRATION_PLAN.parts.
  // Absente : un étalonnage entier sur cette machine.
  part?: number;
  // Nombre de relevés d'un étalonnage sans partie ; défaut : les paramètres
  // déclarés du banc.
  readings?: number;
  underLoadReadings?: number;
}

// Étape en cours, pour dire où l'étalonnage a été interrompu.
type Stage = "preparation" | "build" | "stack" | "start" | "browser" | "under-load" | "result";

// Où en est l'étalonnage : ce que dit `interrupted.json`.
interface Progress {
  stage: Stage;
  // Relevé en cours (relevé jusqu'à la disponibilité, ou sous charge selon l'étape).
  reading?: number | undefined;
  readings: number;
  underLoadReadings: number;
  completedReadings: number;
  completedUnderLoadReadings: number;
}

// Ce que l'interruption doit ranger : le dossier des bruts, les conteneurs de
// la construction du relevé en cours et son service `candidate`.
interface Cleanup {
  artifacts?: string | undefined;
  buildId?: string | undefined;
  service?: CandidateService | undefined;
}

// Étalonnage interrompu (#108) : aucun résultat écrit. Le message est celui
// que la CLI imprime.
export class CalibrationInterrupted extends Error {
  signal: NodeJS.Signals;

  constructor(signal: NodeJS.Signals, where: string) {
    super(`interrupted: ${signal} ${where}`);
    this.name = "CalibrationInterrupted";
    this.signal = signal;
  }
}

export async function calibrateCandidate(options: CalibrateOptions): Promise<{ resultFile: string }> {
  // Dès le verrou du banc pris, SIGINT et SIGTERM interrompent l'étalonnage au
  // lieu d'arrêter le processus.
  const interruption = watchInterruption();
  try {
    return await interruptibleCalibration(options, interruption);
  } finally {
    interruption.dispose();
  }
}

async function interruptibleCalibration(options: CalibrateOptions, interruption: Interruption): Promise<{ resultFile: string }> {
  const { plan, part } = planOf(options);
  const [readings, underLoadReadings] = [plan.readingsPerPart, underLoadReadingsOfPart(plan, part)];
  const progress: Progress = { stage: "preparation", readings, underLoadReadings, completedReadings: 0, completedUnderLoadReadings: 0 };
  const cleanup: Cleanup = {};
  let completed: { resultFile: string } | undefined;
  const commands = interruptibleCommands(async () => {
    completed = await calibrate(options, { progress, cleanup, interruption });
    return completed;
  });
  // Une erreur levée après l'interruption en est la suite : elle n'est pas rangée.
  const settled = commands.result.then(
    () => undefined,
    (error: unknown) => ({ error }),
  );
  const first = await Promise.race([settled, interruption.received]);
  if (typeof first !== "string") {
    if (first?.error !== undefined && interruption.signal() === undefined) throw first.error;
    if (completed !== undefined) return completed;
  }
  const signal = interruption.signal();
  if (signal === undefined) throw new Error("The calibration ended without a result");
  commands.interrupt(signal);
  // Un relevé sous charge est une mesure entière, qui range sa propre mesure
  // interrompue dans sa propre portée de commandes (runner/measure.ts) : le
  // signal relayé ici ne l'atteint pas. Il est attendu jusqu'à l'échéance, au
  // lieu des 2 secondes : sortir avant lui laisserait une mesure sans
  // measure.json.
  let grace: NodeJS.Timeout | undefined;
  const waits: Promise<unknown>[] = [settled, interruption.cutShort];
  if (progress.stage !== "under-load") waits.push(new Promise((resolve) => (grace = setTimeout(resolve, INTERRUPTED_WORK_GRACE_MS))));
  await Promise.race(waits);
  clearTimeout(grace);
  // Ce qui tourne encore est arrêté.
  commands.kill();
  // Un résultat déjà écrit l'a été avant le signal : il est complet.
  if (completed !== undefined) return completed;

  // Les bruts gardent la trace de l'interruption avant tout rangement.
  if (cleanup.artifacts !== undefined) {
    const dir = join(ROOT, cleanup.artifacts);
    await mkdir(dir, { recursive: true });
    const record = { signal, interruptedAt: new Date().toISOString(), ...progress };
    await writeFile(join(dir, "interrupted.json.partial"), `${JSON.stringify(record, null, 2)}\n`);
    await rename(join(dir, "interrupted.json.partial"), join(dir, "interrupted.json"));
  }
  // Rangement : les conteneurs de la construction et le service `candidate`,
  // abrégé au second signal ou à l'échéance ; ce qui reste est alors supprimé
  // sans attendre les sorties du candidat.
  // Une erreur de rangement est dite sur la sortie d'erreur et n'ôte pas le
  // code 3 : le plantage (code 1) est réservé à ce que le banc n'a pas su ranger.
  const reported = (error: unknown) => console.error(`Cleanup after the interruption failed: ${(error as Error).message}`);
  const removing = interruptibleCommands(async () => {
    if (cleanup.buildId !== undefined) await removeBuildContainers(cleanup.buildId);
    if (cleanup.service !== undefined) await stopCandidate(cleanup.service, { immediately: true });
  });
  const done = await Promise.race([removing.result.then(() => undefined, reported), interruption.cutShort]);
  if (typeof done === "string") {
    removing.kill();
    try {
      if (cleanup.buildId !== undefined) await removeBuildContainers(cleanup.buildId);
      if (cleanup.service !== undefined) await removeCandidate(cleanup.service);
    } catch (error) {
      reported(error);
    }
  }
  throw new CalibrationInterrupted(signal, interruptedAt(progress));
}

function interruptedAt({ stage, reading, readings, underLoadReadings }: Progress): string {
  if (reading !== undefined && (stage === "build" || stage === "stack" || stage === "start")) return `during reading ${reading}/${readings}`;
  if (reading !== undefined && stage === "under-load") return `during reading under load ${reading}/${underLoadReadings}`;
  return `during ${stage}`;
}

// Plan suivi et partie faite : ceux du banc avec `--part`, sinon une seule
// partie, qui porte tous les relevés.
function planOf({ part, readings, underLoadReadings }: CalibrateOptions): { plan: CalibrationPlan; part: number } {
  if (part !== undefined) return { plan: { ...CALIBRATION_PLAN }, part };
  return { plan: { parts: 1, readingsPerPart: readings ?? CALIBRATION_PLAN.readingsPerPart, underLoadReadings: underLoadReadings ?? CALIBRATION_PLAN.underLoadReadings }, part: 1 };
}

interface Run {
  progress: Progress;
  cleanup: Cleanup;
  interruption: Interruption;
}

async function calibrate(options: CalibrateOptions, { progress, cleanup, interruption }: Run): Promise<{ resultFile: string }> {
  const { lockTakenAt } = options;
  const { plan, part } = planOf(options);
  const { readings, underLoadReadings } = progress;
  const calibratedAt = new Date();
  const ciRun = ciRunOf(process.env);
  const benchCommit = await stdoutOf("git", ["rev-parse", "HEAD"]);
  const worktree = worktreeState((await spawnCommand("git", [...GIT_STATUS_ARGS])).stdout);
  // Entrées de l'étalonnage (#113), relevées avec le commit et l'état de
  // l'arbre : sa validité se jugera sur elles.
  const inputs = await calibrationInputs();
  const name = resultFileName(calibratedAt, benchCommit, ciRun);
  // La partie distingue les fichiers de deux jobs partis la même seconde.
  const partName = options.part === undefined ? name : name.replace(/\.json$/, `-part${part}.json`);
  const id = `calibration-${partName.replace(/\.json$/, "")}`;
  const resultFile = join(ROOT, options.part === undefined ? LOCAL_CALIBRATION_DIR_FROM_ROOT : CALIBRATION_PARTS_DIR_FROM_ROOT, partName);
  const artifacts = `${ARTIFACTS_DIR_FROM_ROOT}/${id}`;
  cleanup.artifacts = artifacts;

  const candidateDir = join(ROOT, CALIBRATION_CANDIDATE);
  const { files, defects } = await candidateFiles(candidateDir);
  // Le même contrat qu'une mesure (runner/contract-phase.ts) : le candidat
  // d'étalonnage doit être un candidat valide.
  const contract = await contractPhase(candidateDir, defects);
  if (contract.outcome !== "ok") throw new Error(`The calibration candidate breaks the contract: ${contract.outcome}: ${contract.detail}`);
  const { contract: version, build: buildCommand, start: startCommand } = contract.candidate;
  if (version === undefined || startCommand === undefined) throw new Error("A valid contract declares its version and start");
  const runtimeImage = await buildRuntimeImage();
  const buildPlatform = await runtimePlatform();
  const user = containerUser(process.getuid?.(), process.getgid?.());
  // Sans autre délai que le plafond de sécurité.
  const { limits, record: limitsRecord } = measureLimits({ safetyCap: SAFETY_CAP });

  const recorded: CalibrationPart["readings"] = [];
  // Empreintes des contextes de la pile, vérifiées à chaque recréation (#102).
  let imageContexts: StackContextDigests | undefined;
  // Jeton du navigateur de l'étalonnage, passé à chaque recréation de la pile :
  // les versions du navigateur sont relevées avec lui (#160).
  const browserToken = newBrowserToken();
  for (let reading = 1; reading <= readings; reading++) {
    console.log(`Calibration reading ${reading}/${readings}`);
    progress.stage = "build";
    progress.reading = reading;
    const rawDir = join(ROOT, artifacts, `reading-${reading}`);
    const copyDir = join(rawDir, "candidate");
    await mkdir(rawDir, { recursive: true });
    await copyCandidate(candidateDir, files, copyDir);
    const startedAt = new Date().toISOString();

    cleanup.buildId = `${id}-${reading}`;
    const build = await buildCandidate({ measureId: cleanup.buildId, image: RUNTIME_IMAGE, user, rawDir, copyDir, build: buildCommand, limits, collectUsage: true });
    if (build.outcome.outcome !== "ok") throw new Error(`Calibration reading ${reading}: ${build.outcome.outcome}: ${build.outcome.detail}`);

    cleanup.buildId = undefined;
    // Pile recréée comme pour une mesure, puis le candidat démarré seul.
    progress.stage = "stack";
    const service = await candidateService({ rawDir, copyDir, user, start: startCommand, limits });
    cleanup.service = service;
    imageContexts = await recreateStack(randomBytes(32).toString("hex"), { browserToken });
    let start: CalibrationReading["start"];
    try {
      progress.stage = "start";
      await startCandidate(service);
      const upAt = Date.now();
      const outcome = await waitUntilReady(service, limits.readyTimeoutMs);
      const readyMs = Date.now() - upAt;
      if (outcome !== "ok") throw new Error(`Calibration reading ${reading}: ${outcome}`);
      start = { readyMs, ...(await runningUsage(await candidateContainer(service))) };
    } finally {
      await stopCandidate(service);
      cleanup.service = undefined;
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
    progress.completedReadings = reading;
  }

  // Versions du navigateur relevées avant les relevés sous charge : chaque
  // mesure recrée la pile avec son propre jeton du navigateur.
  progress.stage = "browser";
  progress.reading = undefined;
  const browser = await browserVersions(browserToken);

  // Sous la charge de l'oracle et des portes (#100) : chaque relevé est une
  // mesure de diagnostic entière, sous le plafond de sécurité.
  const underLoad: CalibrationPart["underLoadReadings"] = [];
  for (let reading = 1; reading <= underLoadReadings; reading++) {
    console.log(`Calibration reading under load ${reading}/${underLoadReadings}`);
    progress.stage = "under-load";
    progress.reading = reading;
    const { measureDir } = await measureForCalibration({ candidate: CALIBRATION_CANDIDATE, lockTakenAt });
    // Une mesure interrompue se range elle-même, invalide : le relevé n'est pas fait.
    if (interruption.signal() !== undefined) throw new Error(`Calibration reading under load ${reading} interrupted`);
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
    progress.completedUnderLoadReadings = reading;
  }

  progress.stage = "result";
  progress.reading = undefined;
  const env = await readBenchEnv();
  const calibrationPart: CalibrationPart = {
    partFormat: CALIBRATION_FORMAT,
    part,
    plan,
    calibratedAt: calibratedAt.toISOString(),
    candidate: { path: CALIBRATION_CANDIDATE, contentDigest: contentDigest(files), contract: version, ...(buildCommand === undefined ? {} : { build: buildCommand }), start: startCommand },
    environment: {
      benchCommit,
      worktree,
      calibrationInputs: inputs,
      node: process.version,
      ...browser,
      images: await stackImages(),
      imageContexts,
      frozenDate: env.FROZEN_DATE ?? null,
      baseUrl: CANDIDATE_BASE_URL,
      artifacts,
      ...(ciRun === undefined ? {} : { ciRun }),
      runtimeImage,
      buildPlatform,
      containerUser: user,
      port: CANDIDATE_PORT,
      limits: limitsRecord,
      machine: await machine(),
    },
    multiples: DECLARED_MULTIPLES,
    readings: recorded,
    underLoadReadings: underLoad,
  };
  // Sans partie demandée, la seule partie fait le résultat.
  const record = options.part === undefined ? assembleSingleMachine(calibrationPart) : calibrationPart;
  await mkdir(join(resultFile, ".."), { recursive: true });
  await writeFile(`${resultFile}.partial`, `${JSON.stringify(record, null, 2)}\n`);
  // Sans `await` entre le contrôle et le renommage : aucun signal ne s'intercale.
  // Interrompu, l'étalonnage n'écrit aucun résultat ; le résultat renommé est
  // complet.
  if (interruption.signal() !== undefined) {
    rmSync(`${resultFile}.partial`, { force: true });
    throw new Error("The calibration was interrupted before its result was written");
  }
  renameSync(`${resultFile}.partial`, resultFile);
  return { resultFile: relative(ROOT, resultFile) };
}

// Réunit les parties d'un dossier, un fichier JSON chacune, en un résultat
// (#89). En CI, il va dans results/calibration/ ; hors CI, il reste un
// diagnostic. Un refus n'écrit rien.
export async function assembleCalibrationParts(directory: string): Promise<{ resultFile: string }> {
  // Aucune partie téléchargée : le dossier n'existe pas.
  const entries = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const names = entries.filter((name) => name.endsWith(".json")).sort();
  const parts: CalibrationPart[] = [];
  for (const name of names) parts.push(JSON.parse(await readFile(join(directory, name), "utf8")) as CalibrationPart);
  const ciRun: CiRun | undefined = ciRunOf(process.env);
  const record = assembleCalibration(parts, ciRun);
  const benchCommit = String(record.environment["benchCommit"]);
  if (ciRun !== undefined && benchCommit !== (await stdoutOf("git", ["rev-parse", "HEAD"]))) {
    throw new Error(`The parts were read at ${benchCommit}, not at the commit that assembles them`);
  }
  const resultFile = join(ROOT, ciRun === undefined ? LOCAL_CALIBRATION_DIR_FROM_ROOT : CALIBRATION_DIR_FROM_ROOT, resultFileName(new Date(record.calibratedAt), benchCommit, ciRun));
  await mkdir(join(resultFile, ".."), { recursive: true });
  await writeFile(`${resultFile}.partial`, `${JSON.stringify(record, null, 2)}\n`);
  await rename(`${resultFile}.partial`, resultFile);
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
