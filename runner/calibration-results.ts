// Résultats d'étalonnage versionnés (spec de l'étape 3, « Candidat
// d'étalonnage ») : lecture de results/calibration/ et résultat appliqué aux
// mesures, parmi les étalonnages faits en CI, avec sa validité pour la copie
// du dépôt (runner/calibration.ts).
// Seuls les fichiers suivis par Git comptent : un artefact de CI téléchargé
// mais pas encore versionné n'est jamais appliqué.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { citedFileSha256 as digestOf } from "../shared/digest.ts";
import { stdoutOf } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";
import { type CalibrationFile, type CalibrationIdentity, calibrationStaleness, chooseCalibration, type Multiples, type ValidityRecord } from "./calibration.ts";
import { calibrationInputs } from "./calibration-inputs.ts";
import type { BuildPlatform } from "./candidate-runtime.ts";
import type { AppliedCalibration, Limits } from "./limits.ts";
import { CALIBRATION_DIR_FROM_ROOT } from "./paths.ts";

type StoredCalibration = CalibrationIdentity &
  ValidityRecord & { environment: { buildPlatform?: BuildPlatform }; multiples: Multiples; limits: Limits };

// Résultat d'étalonnage appliqué, ou `undefined` tant qu'aucun étalonnage de
// CI n'est versionné.
export async function appliedCalibration(): Promise<AppliedCalibration | undefined> {
  const tracked = await stdoutOf("git", ["ls-files", "--", `${CALIBRATION_DIR_FROM_ROOT}/*.json`]);
  const files: CalibrationFile<StoredCalibration>[] = [];
  for (const file of tracked === "" ? [] : tracked.split("\n")) {
    files.push({ file, record: JSON.parse(await readFile(join(ROOT, file), "utf8")) as StoredCalibration });
  }
  const current = await calibrationInputs();
  const chosen = chooseCalibration(files, current);
  if (chosen === undefined) return undefined;
  const { multiples, limits, environment } = chosen.record;
  const stale = calibrationStaleness(chosen.record, current);
  const declared = environment.calibrationInputs?.digest;
  return {
    file: chosen.file,
    digest: await digestOf(join(ROOT, chosen.file)),
    multiples,
    limits,
    ...(declared === undefined ? {} : { calibrationInputsDigest: declared }),
    measureInputsDigest: current.digest,
    ...(stale === undefined ? {} : { stale }),
    ...(environment.buildPlatform === undefined ? {} : { buildPlatform: environment.buildPlatform }),
  };
}
