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
//   humaine (règle 5 de PROTOCOL.md). Un commit qui l'ajoute en le déplaçant
//   d'ailleurs en est une aussi : sans cela, un run déplacé paraîtrait ajouté
//   après la déclaration, sans historique (revue de spec de #202).
// - Les runs de candidates/ sont les dossiers candidates/<répertoire>/<run>
//   de l'arbre : le verdict refuse un run qui n'est dans aucune configuration.
//
// Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CANDIDATES } from "./configuration.ts";
import type { DeclarationFacts, HypothesisFile } from "./hypothesis.ts";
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
    declared: declaredAt(root, commit, file),
    candidates: candidateRuns(root),
    descends: (descendant) => {
      const { status, stderr } = git(root, ["merge-base", "--is-ancestor", commit, descendant]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new ScoreError(`Git cannot tell whether ${descendant} descends from ${commit}: ${stderr.trim()}`);
    },
    candidateHistory: (candidate) => candidateHistory(root, candidate),
  };
}

// Commit qui ajoute un candidat et ses corrections humaines, dans
// l'historique de `revision` : pour le coût d'un run (#225), le commit du
// banc de ses mesures, qui fige le candidat mesuré.
export function candidateHistory(root: string, candidate: string, revision = "HEAD"): { addedIn: string; corrections: string[] } {
  const all = gitOut(root, ["log", "--format=%H", revision, "--", candidate]).split("\n").filter((line) => line !== "");
  const addedIn = all.at(-1);
  if (addedIn === undefined) throw new ScoreError(`Candidate ${candidate} has no commit`);
  const outside = gitOut(root, ["log", "--format=%H", revision, "--", candidate, `:(exclude)${candidate}/provenance`]).split("\n").filter((line) => line !== "");
  // Sans filtre de chemin, Git voit les deux côtés d'un déplacement.
  const moved = gitOut(root, ["show", "--format=", "--name-status", "--find-renames", addedIn])
    .split("\n")
    .some((line) => line.startsWith("R") && (line.split("\t")[2] ?? "").startsWith(`${candidate}/`));
  return { addedIn, corrections: [...(moved ? [addedIn] : []), ...outside.filter((hash) => hash !== addedIn)] };
}

// Contenu de la déclaration à son commit ; un fichier qui n'est pas du JSON
// n'est pas une déclaration.
function declaredAt(root: string, commit: string, file: string): HypothesisFile {
  const text = gitOut(root, ["show", `${commit}:${file}`]);
  try {
    return JSON.parse(text) as HypothesisFile;
  } catch {
    throw new ScoreError(`${file} at ${commit} is not JSON`);
  }
}

// Dossiers candidates/<répertoire>/<run> de l'arbre de travail.
function candidateRuns(root: string): string[] {
  const top = join(root, CANDIDATES);
  if (!existsSync(top)) return [];
  const folders = (path: string) => readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).toSorted();
  return folders(top).flatMap((directory) => folders(join(top, directory)).map((run) => `${CANDIDATES}${directory}/${run}`));
}
