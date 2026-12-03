// Faits Git d'une configuration (revue de conception de #233, points A3, A4
// et B2, validée par Karim le 04/12) : les versions de son fichier, les
// suppressions sous son répertoire de runs et ses relevés, et ce que chaque
// run et chaque relevé portait au commit qui l'ajoute. Une retouche ultérieure
// du relevé d'agent-run ou du journal (sous provenance/, que les corrections
// humaines ne comptent pas, ADR 0010) ne se lit donc pas.
//
// Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AGENT_RUN_FILE, type ConfigurationFile, type ConfigurationHistory, type ConfigurationTree, INTERRUPTIONS } from "./configuration.ts";
import { journalName } from "./cost.ts";
import { ScoreError } from "./input.ts";

function git(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function gitOut(root: string, args: readonly string[]): string {
  const result = git(root, args);
  if (result.status !== 0) throw new ScoreError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function lines(text: string): string[] {
  return text.split("\n").filter((line) => line !== "");
}

// Le commit le plus ancien qui touche `path`.
function addedIn(root: string, path: string): string {
  const commit = lines(gitOut(root, ["log", "--format=%H", "--", path])).at(-1);
  if (commit === undefined) throw new ScoreError(`${path} has no commit`);
  return commit;
}

// Contenu d'un fichier à un commit ; absent s'il n'y est pas.
function shown(root: string, commit: string, path: string): string | undefined {
  const result = git(root, ["show", `${commit}:${path}`]);
  return result.status === 0 ? result.stdout : undefined;
}

export function configurationHistory(root: string, path: string, file: ConfigurationFile): ConfigurationHistory {
  const commits = lines(gitOut(root, ["log", "--format=%H", "--topo-order", "--reverse", "--", path]));
  const versions = commits.map((commit) => ({ commit, text: shown(root, commit, path) ?? "" }));
  const modified = gitOut(root, ["status", "--porcelain", "--", path]) !== "";
  // Sans détection des déplacements : un run déplacé hors du répertoire y
  // apparaît supprimé.
  const deleted = [...new Set(lines(gitOut(root, ["log", "--no-renames", "--diff-filter=D", "--name-only", "--format=", "--", `${file.directory}/`, `${INTERRUPTIONS}${file.id}/`])))].sort();
  return {
    file: path,
    versions,
    modified,
    deleted,
    addedIn: (added) => addedIn(root, added),
    isAncestor: (ancestor, descendant) => {
      const { status, stderr } = git(root, ["merge-base", "--is-ancestor", ancestor, descendant]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new ScoreError(`Git cannot tell whether ${ancestor} is an ancestor of ${descendant}: ${stderr.trim()}`);
    },
  };
}

function folders(path: string): string[] {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).toSorted() : [];
}

// Dossiers de runs et de relevés de l'arbre de travail ; provenance des runs
// et fichiers des relevés, au commit qui les ajoute.
export function configurationTree(root: string, file: ConfigurationFile): ConfigurationTree {
  const candidateDirs = folders(join(root, file.directory)).map((run) => `${file.directory}/${run}`);
  const journal = journalName(file.tool);
  const records = `${INTERRUPTIONS}${file.id}`;
  const interruptions = folders(join(root, records)).map((name) => {
    const path = `${records}/${name}`;
    const commit = addedIn(root, path);
    const names = lines(gitOut(root, ["ls-tree", "--name-only", commit, `${path}/`])).map((entry) => entry.slice(path.length + 1));
    return { path, files: Object.fromEntries(names.map((entry) => [entry, shown(root, commit, `${path}/${entry}`) ?? ""])) };
  });
  return {
    candidateDirs,
    provenance: (candidate) => {
      const commit = addedIn(root, candidate);
      const agentRun = shown(root, commit, `${candidate}/${AGENT_RUN_FILE}`);
      const text = journal === undefined ? undefined : shown(root, commit, `${candidate}/provenance/${journal}`);
      return { ...(agentRun === undefined ? {} : { agentRun }), ...(text === undefined ? {} : { journal: text }) };
    },
    interruptions,
  };
}
