// Faits Git des exécutions d'étalonnage (score/calibration-runs.ts, #249). Il
// faut l'historique complet : en CI, `fetch-depth: 0`. Un commit absent est
// une erreur, jamais « d'autres entrées ».
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { calibrationFreeze, type CalibrationFacts } from "./calibration-runs.ts";
import type { CampaignFile } from "./campaign-file.ts";
import { git, gitOut, isAncestor } from "./git.ts";
import { ScoreError } from "./input.ts";

export function calibrationFacts(root: string, { freeze, benchCommit }: { freeze: string; benchCommit: string }): CalibrationFacts {
  const same = (from: string, to: string, paths: readonly string[]) => {
    if (paths.length === 0) throw new ScoreError("A calibration without input paths cannot be compared");
    const { status, stderr } = git(root, ["diff", "--quiet", "--no-renames", from, to, "--", ...paths]);
    if (status === 0) return true;
    if (status === 1) return false;
    throw new ScoreError(`Git cannot compare the calibration inputs of ${from} and ${to}: ${stderr.trim()}`);
  };
  return {
    frozenAt: gitOut(root, ["show", "-s", "--format=%cI", `${freeze}^{commit}`]).trim(),
    sameInputs: (commit, paths) => same(commit, benchCommit, paths),
    changesInputs: (commit, paths) => !same(`${commit}^1`, commit, paths),
    descendsFrom: (commit, ancestor) => isAncestor(root, ancestor, commit),
    onMainLine: (commit) => gitOut(root, ["rev-list", "--first-parent", benchCommit]).split("\n").includes(commit),
  };
}

// Les faits Git d'une campagne, ancrés sur son gel des étalonnages (G2 s'il
// existe, sinon G1 ; revue de conception de #310, point 11) : le chargeur et
// le contrôle en ligne passent tous deux par ici. Absents sans gel.
export function campaignCalibrationFacts(root: string, file: Pick<CampaignFile, "criteriaFreeze" | "secondFreeze" | "benchCommit">): CalibrationFacts | undefined {
  const freeze = calibrationFreeze(file);
  return freeze === undefined ? undefined : calibrationFacts(root, { freeze, benchCommit: file.benchCommit });
}

// Un fichier de campagne, son relevé ou un résultat d'étalonnage, lus dans
// l'arbre de travail : jamais à travers un lien symbolique.
export function readRegularFile(root: string, path: string): string {
  if (realpathSync(join(root, path)) !== join(realpathSync(root), path)) throw new ScoreError(`${path} is reached through a symbolic link`);
  return readFileSync(join(root, path), "utf8");
}
