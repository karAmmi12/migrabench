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
// `migrabench report` : écrit sous site/ la page technique, la page publique
// et les pages du guide, depuis les seuls fichiers versionnés (#203,
// report/generate.ts). Sans pile ni verrou du banc. Code 0, ou 1 si le score
// refuse une entrée.
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { acquireBenchLockOrExit } from "../shared/bench-lock.ts";
import { assembleCalibrationParts, CalibrationInterrupted, calibrateCandidate } from "./calibrate.ts";
import { CALIBRATION_PLAN } from "./calibration-assembly.ts";
import { measureCandidate } from "./measure.ts";

const USAGE = [
  "Usage: migrabench measure --candidate <directory> [--counted] [--timeout-cap-ms <milliseconds>]",
  "       migrabench calibrate [--readings <count>] [--under-load-readings <count>]",
  "       migrabench calibrate --part <number>",
  "       migrabench calibrate --assemble <directory>",
  "       migrabench report",
].join("\n");

function refuse(message: string): never {
  console.error(`refused-usage: ${message}`);
  console.error(USAGE);
  process.exit(4);
}

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { candidate: { type: "string" }, counted: { type: "boolean" }, "timeout-cap-ms": { type: "string" }, readings: { type: "string" }, "under-load-readings": { type: "string" }, part: { type: "string" }, assemble: { type: "string" } } });
} catch (error) {
  refuse((error as Error).message);
}
const { positionals, values } = parsed;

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

// Plafond des délais, diagnostic seulement : un nombre entier de
// millisecondes, contrôlé par measureCandidate.
const timeoutCap = values["timeout-cap-ms"];
const salt = process.env.ORACLE_SALT;
const result = await measureCandidate({
  candidate: values.candidate,
  counted: values.counted === true,
  ...(salt === undefined ? {} : { salt }),
  ...(timeoutCap === undefined ? {} : { timeoutCapMs: /^\d+$/.test(timeoutCap) ? Number(timeoutCap) : Number.NaN }),
});
if (!result.written) {
  if (result.refusal === "refused-usage") refuse(result.message);
  console.error(`${result.refusal}: ${result.message}`);
  process.exit(4);
}

console.log();
console.log(`Measure: ${relative(process.cwd(), result.measureDir)}`);
console.log(`Outcome: ${result.outcome.category} (${result.outcome.reason})`);
console.log(values.counted === true ? "Planned to count: written under results/counted/, to be versioned." : "Diagnostic measure.");
if (salt !== undefined) console.log("Salt imposed: diagnostic measure.");
if (timeoutCap !== undefined) console.log(`Timeout cap imposed (${timeoutCap} ms): diagnostic measure.`);
console.log("The stack now runs with this measure's salt: run `npm run stack:up` before `npm test`.");
process.exitCode = result.exitCode;
