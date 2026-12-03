// Faits Git de la déclaration des indicateurs principaux (revue de
// conception de #202, validée par Karim le 03/12, points A3, D2 et D3). Seul
// module du score qui lit autre chose que des fichiers : il lance `git` sur
// le dépôt, et score/hypothesis.ts reçoit ses réponses.
//
// - Le commit de la déclaration est le dernier commit qui a modifié son
//   fichier : toute retouche crée un commit postérieur aux mesures, et le
//   score refuse alors de trancher. Un fichier modifié depuis son commit, ou
//   jamais commité, est refusé.
// - « Antérieur » se lit dans l'ascendance Git (`git merge-base
//   --is-ancestor`), jamais dans les dates, qui se réécrivent.
// - Un candidat est ajouté par le commit de sa sortie brute (ADR 0010) ; tout
//   commit qui le modifie ensuite hors de provenance/ est une correction
//   humaine (règle 5 de PROTOCOL.md).
//
// Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { spawnSync } from "node:child_process";
import type { DeclarationFacts } from "./hypothesis.ts";
import { HYPOTHESIS_FILE } from "./hypothesis.ts";
import { ScoreError } from "./input.ts";

function git(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function gitOut(root: string, args: readonly string[]): string {
  const result = git(root, args);
  if (result.status !== 0) throw new ScoreError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

export function declarationFacts(root: string, file: string = HYPOTHESIS_FILE): DeclarationFacts {
  const commit = gitOut(root, ["log", "-1", "--format=%H", "--", file]);
  if (commit === "") throw new ScoreError(`${file} has no commit: the declaration is not frozen`);
  if (gitOut(root, ["status", "--porcelain", "--", file]) !== "") throw new ScoreError(`${file} differs from its last commit ${commit}: the declaration is not frozen`);
  return {
    file,
    commit,
    descends: (descendant) => {
      const { status, stderr } = git(root, ["merge-base", "--is-ancestor", commit, descendant]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new ScoreError(`Git cannot tell whether ${descendant} descends from ${commit}: ${stderr.trim()}`);
    },
    candidateHistory: (candidate) => {
      const all = gitOut(root, ["log", "--format=%H", "--", candidate]).split("\n").filter((line) => line !== "");
      const addedIn = all.at(-1);
      if (addedIn === undefined) throw new ScoreError(`Candidate ${candidate} has no commit`);
      const outside = gitOut(root, ["log", "--format=%H", "--", candidate, `:(exclude)${candidate}/provenance`]).split("\n").filter((line) => line !== "");
      return { addedIn, corrections: outside.filter((hash) => hash !== addedIn) };
    },
  };
}
