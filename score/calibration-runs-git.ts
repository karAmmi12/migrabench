// Faits Git des exécutions d'étalonnage (score/calibration-runs.ts, #249). Il
// faut l'historique complet : en CI, `fetch-depth: 0`. Un commit absent est
// une erreur, jamais « d'autres entrées ».
import { type CalibrationFacts } from "./calibration-runs.ts";
import { git, gitOut, isAncestor } from "./git.ts";
import { ScoreError } from "./input.ts";

export function calibrationFacts(root: string, { freeze, benchCommit }: { freeze: string; benchCommit: string }): CalibrationFacts {
  return {
    frozenAt: gitOut(root, ["show", "-s", "--format=%cI", `${freeze}^{commit}`]).trim(),
    sameInputs: (commit, paths) => {
      if (paths.length === 0) throw new ScoreError("A calibration without input paths cannot be compared");
      const { status, stderr } = git(root, ["diff", "--quiet", "--no-renames", commit, benchCommit, "--", ...paths]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new ScoreError(`Git cannot compare the calibration inputs of ${commit} and ${benchCommit}: ${stderr.trim()}`);
    },
    descendsFrom: (commit, ancestor) => isAncestor(root, ancestor, commit),
  };
}
