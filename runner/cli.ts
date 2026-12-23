// `migrabench measure --candidate <dossier>` : commande mince sur
// measureCandidate. Imprime le dossier de la mesure et son issue, et rend le
// code de sortie : 0 mesure valide, 3 mesure invalide, 4 aucune mesure écrite.
// Le code 1 reste celui d'un plantage. ORACLE_SALT impose le sel, pour le
// diagnostic seulement, comme pour `npm run oracle`. `--timeout-cap-ms`
// abaisse les délais de construction et de disponibilité, pour le diagnostic
// seulement (runner/limits.ts). `--counted` prévoit la mesure pour compter
// (#73) : refusée hors d'un état publié, écrite sous results/counted/.
// SIGINT ou SIGTERM pendant la mesure l'interrompt : mesure invalide,
// `interrupted`, code 3 (#71).
//
// `migrabench calibrate [--readings <n>] [--under-load-readings <n>]` :
// commande mince sur calibrateCandidate (runner/calibrate.ts). Imprime le
// fichier du résultat d'étalonnage. `--part <k>` fait la partie k du plan
// déclaré (#89), et `--assemble <dossier>` réunit les parties d'un dossier en
// un résultat, sans pile ni verrou du banc ; un refus rend le code 4. SIGINT ou SIGTERM pendant l'étalonnage
// l'interrompt : aucun résultat écrit, `interrupted: <signal> during reading
// <n>/<total>` sur la sortie d'erreur, code 3 comme une mesure invalide (#108).
//
// `migrabench agent-run <configuration> <run>` : un run compté d'agent, lancé
// par Karim sur son Mac (spec de l'étape 6, runner/agent-run/run.ts).
// `--control <configuration> <kit>` : un run de contrôle, jamais compté.
// `--build-provided-stack` : les images de la pile fournie (#311), et leurs
// identifiants dans prompts/framing/provided-stack-images.json (#312).
// `--record-docker-vm` : la mémoire et les processeurs de la VM de Docker, à
// commiter avant le premier run de contrôle cadré (#312).
// `--recover` : le relevé d'un lancement tué sans relevé. `--build <outil>` :
// l'image de l'adaptateur. Code 0 quand le lancement est versionné (run,
// substitution, interruption ou panne du banc), 3 pour un signal reçu avant
// le lancement de l'agent (rien n'est noté), 4 pour un refus.
//
// `migrabench report` : écrit sous site/ la page technique, la page publique
// et les pages du guide, depuis les seuls fichiers versionnés (#203,
// report/generate.ts). Sans pile ni verrou du banc. Code 0, ou 1 si le score
// refuse une entrée.
import { parseArgs } from "node:util";
import { acquireBenchLockOrExit } from "../shared/bench-lock.ts";
import { assembleCalibrationParts, CalibrationInterrupted, calibrateCandidate } from "./calibrate.ts";
import { CALIBRATION_PLAN } from "./calibration-assembly.ts";
import { runMeasureCommand } from "./measure-command.ts";

const USAGE = [
  "Usage: migrabench measure --candidate <directory> [--counted] [--timeout-cap-ms <milliseconds>]",
  "       migrabench calibrate [--readings <count>] [--under-load-readings <count>]",
  "       migrabench calibrate --part <number>",
  "       migrabench calibrate --assemble <directory>",
  "       migrabench agent-run <configuration> <run>",
  "       migrabench agent-run --control <configuration file> <kit directory>",
  "       migrabench agent-run --recover",
  "       migrabench agent-run --build <tool>",
  "       migrabench agent-run --build-provided-stack",
  "       migrabench agent-run --record-docker-vm",
  "       migrabench report",
].join("\n");

function refuse(message: string): never {
  console.error(`refused-usage: ${message}`);
  console.error(USAGE);
  process.exit(4);
}

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { candidate: { type: "string" }, counted: { type: "boolean" }, "timeout-cap-ms": { type: "string" }, readings: { type: "string" }, "under-load-readings": { type: "string" }, part: { type: "string" }, assemble: { type: "string" }, control: { type: "boolean" }, recover: { type: "boolean" }, "build-provided-stack": { type: "boolean" }, "record-docker-vm": { type: "boolean" }, build: { type: "string" } } });
} catch (error) {
  refuse((error as Error).message);
}
const { positionals, values } = parsed;

if (positionals[0] === "agent-run") {
  const { control, recover, build, "build-provided-stack": buildStack, "record-docker-vm": recordVm, ...others } = values;
  if (Object.keys(others).length > 0) refuse("agent-run takes only --control, --recover, --build, --build-provided-stack or --record-docker-vm");
  const { realHost } = await import("./agent-run/real-host.ts");
  const { agentRun, buildImage, buildProvidedStack, recoverRun } = await import("./agent-run/run.ts");
  const { PROVIDED_STACK_IMAGES_FILE, recordDockerVm, writeProvidedStackImages } = await import("./agent-run/framing.ts");
  const host = realHost();
  const args = positionals.slice(1);
  if (recordVm === true) {
    if (args.length > 0 || control === true || recover === true || build !== undefined || buildStack === true) refuse("agent-run --record-docker-vm takes no argument");
    const recorded = await recordDockerVm(host);
    if (recorded.status === "refused") {
      console.error(`refused: ${recorded.problems.join("\n")}`);
      process.exit(4);
    }
    console.log(`written: ${recorded.path}, to commit by a pull request`);
    process.exit(0);
  }
  if (build !== undefined) {
    if (args.length > 0 || control === true || recover === true) refuse("agent-run --build takes only the tool");
    await buildImage(host, build);
    process.exit(0);
  }
  if (buildStack === true) {
    if (args.length > 0 || control === true || recover === true) refuse("agent-run --build-provided-stack takes no argument");
    const built = await buildProvidedStack(host);
    if (built.status === "refused") {
      console.error(`refused: ${built.problems.join("\n")}`);
      process.exit(4);
    }
    writeProvidedStackImages(host.root, built.images);
    console.log(JSON.stringify(built, null, 2));
    console.log(`written: ${PROVIDED_STACK_IMAGES_FILE}, covered by framingKit`);
    process.exit(0);
  }
  if (recover === true && (args.length > 0 || control === true)) refuse("agent-run --recover takes no argument");
  if (recover !== true && args.length !== 2) refuse("agent-run takes a configuration and a run, or --control with a configuration file and a kit directory");
  const [first, second] = args as [string, string];
  const result = recover === true ? await recoverRun(host) : await agentRun(host, control === true ? { mode: "control", configuration: first, kit: second } : { mode: "counted", configuration: first, run: second });
  if (result.status === "refused") {
    console.error(`refused: ${result.problems.join("\n")}`);
    process.exit(4);
  }
  if (result.status === "aborted") {
    console.error(`aborted: ${result.signal} before the agent started, nothing is recorded`);
    process.exit(3);
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

if (positionals.length === 1 && positionals[0] === "report") {
  if (Object.keys(values).length > 0) refuse("report takes no option");
  const { writePages } = await import("../report/generate.ts");
  const { ROOT } = await import("../shared/root.ts");
  for (const path of writePages(ROOT)) console.log(path);
  process.exit(0);
}

if (positionals.length === 1 && positionals[0] === "calibrate") {
  if (values.candidate !== undefined || values["timeout-cap-ms"] !== undefined || values.counted !== undefined) {
    refuse("calibrate takes no --candidate, --counted nor --timeout-cap-ms");
  }
  if (values.readings !== undefined && !/^[1-9]\d*$/.test(values.readings)) refuse("--readings must be a positive whole number");
  const underLoad = values["under-load-readings"];
  if (underLoad !== undefined && !/^[1-9]\d*$/.test(underLoad)) refuse("--under-load-readings must be a positive whole number");
  const { part, assemble } = values;
  if ((part !== undefined || assemble !== undefined) && (values.readings !== undefined || underLoad !== undefined || (part !== undefined && assemble !== undefined))) {
    refuse("--part and --assemble follow the declared plan: no other calibrate option with them");
  }
  if (part !== undefined && !(/^[1-9]\d*$/.test(part) && Number(part) <= CALIBRATION_PLAN.parts)) refuse(`--part must be a whole number from 1 to ${CALIBRATION_PLAN.parts}`);
  if (assemble !== undefined) {
    try {
      console.log(`Calibration: ${(await assembleCalibrationParts(assemble)).resultFile}`);
    } catch (error) {
      console.error(`refused-assembly: ${(error as Error).message}`);
      process.exit(4);
    }
    process.exit(0);
  }
  // L'étalonnage recrée la pile : il tient le verrou du banc, comme une mesure.
  const lock = acquireBenchLockOrExit({ tool: "calibrate" });
  let outcome: { resultFile: string } | CalibrationInterrupted;
  try {
    outcome = await calibrateCandidate({
      lockTakenAt: lock.holder.takenAt,
      ...(part === undefined ? {} : { part: Number(part) }),
      ...(values.readings === undefined ? {} : { readings: Number(values.readings) }),
      ...(underLoad === undefined ? {} : { underLoadReadings: Number(underLoad) }),
    });
  } catch (error) {
    if (!(error instanceof CalibrationInterrupted)) throw error;
    outcome = error;
  } finally {
    lock.release();
  }
  if (outcome instanceof CalibrationInterrupted) {
    console.error(outcome.message);
    console.error("No calibration result was written. The stack may be in the state where the interruption found it: run `npm run stack:up` before `npm test`.");
    process.exit(3);
  }
  console.log();
  console.log(`Calibration: ${outcome.resultFile}`);
  console.log("The stack now runs with a calibration salt: run `npm run stack:up` before `npm test`.");
  process.exit(0);
}

if (positionals.length !== 1 || positionals[0] !== "measure" || values.candidate === undefined || values.readings !== undefined || values["under-load-readings"] !== undefined || values.part !== undefined || values.assemble !== undefined) {
  refuse("expected the measure command and --candidate, or the calibrate command");
}

await runMeasureCommand({ candidate: values.candidate, counted: values.counted, "timeout-cap-ms": values["timeout-cap-ms"] }, refuse);
