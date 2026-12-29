// Faits Git d'une configuration (revue de conception de #233, points A3, A4
// et B2, validée par Karim le 04/12) : les versions de son fichier, les
// suppressions sous son répertoire de runs et ses relevés, et ce que chaque
// run et chaque relevé portait au commit qui l'ajoute. Une retouche ultérieure
// du relevé d'agent-run ou du journal (sous provenance/, que les corrections
// humaines ne comptent pas, ADR 0010) ne se lit donc pas.
//
// Il faut l'historique complet : en CI, `fetch-depth: 0`.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../shared/digest.ts";
import { AGENT_RUN_FILE, type ConfigurationFile, type ConfigurationHistory, type ConfigurationTree, type FramingFiles, INTERRUPTIONS, SKILL_FILE, WITH_FRAMING } from "./configuration.ts";
import { CONDITIONS } from "./campaign-checks.ts";
import { CONDITIONS_FILE, PROBE_GATEWAY_FILE } from "./conditions.ts";
import { journalName } from "./cost.ts";
import { STACK_LOGS } from "./framing-usage.ts";
import { git, gitOut, isAncestor } from "./git.ts";
import { GATEWAY_FILE, ROLLOUT_FILE, TOOL_LOG_FILE } from "./session-models.ts";
import { ScoreError } from "./input.ts";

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
    isAncestor: (ancestor, descendant) => isAncestor(root, ancestor, descendant),
  };
}

function folders(path: string): string[] {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).toSorted() : [];
}

// Les fichiers du kit de cadrage que couvre `framingKit` (spec 07, « Le kit de
// cadrage » ; revue de conception de #310, point 10) : les skills, la notice,
// et pour la pile fournie sa description, l'identifiant de ses images, le
// code qui la construit et la lance (runner/provided-stack/, dossier à part)
// et le service d'archivage de son contexte de construction. La copie
// expurgée, aussi dans ce contexte, est couverte par le `kit`.
export const FRAMING_SKILLS = "prompts/framing/skills";
export const FRAMING_NOTICE = "prompts/framing/pile.md";
export const PROVIDED_STACK_FILES = ["prompts/framing/provided-stack.json", "prompts/framing/provided-stack-images.json", "fixtures/archive-service/server.ts"] as const;
export const PROVIDED_STACK_CODE = "runner/provided-stack";

// Lus dans l'arbre de travail, qui doit être celui du dernier commit sur ces
// chemins ; jamais à travers un lien symbolique.
export function framingFiles(root: string): FramingFiles {
  const paths = [FRAMING_SKILLS, FRAMING_NOTICE, ...PROVIDED_STACK_FILES, PROVIDED_STACK_CODE];
  const dirty = lines(gitOut(root, ["status", "--porcelain", "--untracked-files=all", "--", ...paths])).map((line) => line.slice(3));
  if (dirty.length > 0) throw new ScoreError(`The framing files differ from their last commit: ${dirty.join(", ")}`);
  // Les seuls fichiers que Git suit : un fichier ignoré ne compte pas, un lien
  // symbolique, sur un fichier ou un dossier, est refusé (revue Gemini de
  // #333). L'arbre est celui du dernier commit : le contenu se lit sur le disque.
  const tracked = new Map<string, string>();
  for (const entry of gitOut(root, ["ls-files", "-s", "-z", "--", ...paths]).split("\0").filter((line) => line !== "")) {
    const [meta = "", path = ""] = entry.split("\t");
    const mode = meta.split(" ")[0];
    if (mode !== "100644" && mode !== "100755") throw new ScoreError(`${path} is not a regular file`);
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (stat === undefined || !stat.isFile()) throw new ScoreError(`${path} is not a regular file`);
    tracked.set(path, cited(sha256(readFileSync(join(root, path)))));
  }
  // Les fichiers suivis sous un dossier, chemin relatif à lui.
  const under = (dir: string): Record<string, string> => {
    const found: [string, string][] = [...tracked].filter(([path]) => path.startsWith(`${dir}/`)).map(([path, digest]) => [path.slice(dir.length + 1), digest]);
    return Object.fromEntries(found.toSorted(([a], [b]) => a.localeCompare(b)));
  };
  const names = [...new Set([...tracked.keys()].filter((path) => path.startsWith(`${FRAMING_SKILLS}/`)).map((path) => path.slice(FRAMING_SKILLS.length + 1).split("/")[0] as string))].toSorted();
  const skills = Object.fromEntries(names.map((name) => [name, under(`${FRAMING_SKILLS}/${name}`)]));
  const providedStack: Record<string, string> = {};
  // Chaque fichier de la pile fournie est exigé : un kit calculé sans l'un
  // d'eux ne serait pas celui de la pile (revue de la spec de #310).
  const missing = (path: string) => new ScoreError(`The provided stack has no ${path}: its digest cannot be recomputed`);
  for (const path of PROVIDED_STACK_FILES) {
    const digest = tracked.get(path);
    if (digest === undefined) throw missing(path);
    providedStack[path] = digest;
  }
  const code = Object.entries(under(PROVIDED_STACK_CODE));
  if (code.length === 0) throw missing(PROVIDED_STACK_CODE);
  for (const [path, digest] of code) providedStack[`${PROVIDED_STACK_CODE}/${path}`] = digest;
  const notice = tracked.get(FRAMING_NOTICE);
  return { skills, ...(notice === undefined ? {} : { notice }), providedStack };
}

// Le kit de cadrage, et le texte de chaque skill dans le même arbre (#315).
function framingOf(root: string): { framing: FramingFiles; skillTexts: Record<string, string> } {
  const framing = framingFiles(root);
  const named = Object.keys(framing.skills).filter((name) => framing.skills[name]?.[SKILL_FILE] !== undefined);
  return { framing, skillTexts: Object.fromEntries(named.map((name) => [name, readFileSync(join(root, FRAMING_SKILLS, name, SKILL_FILE), "utf8")])) };
}

// Les relevés refusés d'une configuration cadrée (results/conditions/<id>/),
// lus au commit qui ajoute chacun, comme les relevés d'interruption, avec
// les commits qui le touchent ensuite (relecture Gemini de #333, bloquant 2).
export function conditionsReadings(root: string, id: string): { path: string; addedIn: string; rewrittenIn: string[]; files: Record<string, string> }[] {
  const folder = `${CONDITIONS}${id}`;
  return folders(join(root, folder)).map((name) => {
    const path = `${folder}/${name}`;
    const commits = lines(gitOut(root, ["log", "--format=%H", "--", `${path}/`]));
    const addedIn = commits.at(-1);
    if (addedIn === undefined) throw new ScoreError(`${path} has no commit`);
    const names = lines(gitOut(root, ["ls-tree", "--name-only", addedIn, `${path}/`])).map((entry) => entry.slice(path.length + 1));
    return { path, addedIn, rewrittenIn: commits.slice(0, -1), files: Object.fromEntries(names.map((entry) => [entry, shown(root, addedIn, `${path}/${entry}`) ?? ""])) };
  });
}

// Les fichiers que l'historique supprime de results/conditions/, sans
// détection des déplacements.
export function deletedConditions(root: string): string[] {
  return [...new Set(lines(gitOut(root, ["log", "--no-renames", "--diff-filter=D", "--name-only", "--format=", "--", CONDITIONS])))].toSorted();
}

// Dossiers de runs et de relevés de l'arbre de travail ; provenance des runs
// et fichiers des relevés, au commit qui les ajoute ; fichiers du kit de
// cadrage pour une configuration cadrée.
export function configurationTree(root: string, file: ConfigurationFile): ConfigurationTree {
  const candidateDirs = folders(join(root, file.directory)).map((run) => `${file.directory}/${run}`);
  const journal = journalName(file.tool);
  const records = `${INTERRUPTIONS}${file.id}`;
  const interruptions = folders(join(root, records)).map((name) => {
    const path = `${records}/${name}`;
    const commit = addedIn(root, path);
    // Sous-dossiers compris : les journaux d'accès de la pile fournie sont sous
    // provided-stack/ (#315).
    const names = lines(gitOut(root, ["ls-tree", "-r", "--name-only", commit, `${path}/`])).map((entry) => entry.slice(path.length + 1));
    return { path, files: Object.fromEntries(names.map((entry) => [entry, shown(root, commit, `${path}/${entry}`) ?? ""])) };
  });
  return {
    candidateDirs,
    ...(file.framing === WITH_FRAMING ? framingOf(root) : {}),
    provenance: (candidate) => {
      const commit = addedIn(root, candidate);
      const agentRun = shown(root, commit, `${candidate}/${AGENT_RUN_FILE}`);
      const text = journal === undefined ? undefined : shown(root, commit, `${candidate}/provenance/${journal}`);
      const gateway = shown(root, commit, `${candidate}/provenance/${GATEWAY_FILE}`);
      const rollout = shown(root, commit, `${candidate}/provenance/${ROLLOUT_FILE}`);
      // Journal de l'outil (#235) : témoin d'un run au relais.
      const toolLog = shown(root, commit, `${candidate}/provenance/${TOOL_LOG_FILE}`);
      // Lancement cadré (#310) : le relevé des conditions et la sonde.
      const conditions = file.framing === WITH_FRAMING ? shown(root, commit, `${candidate}/provenance/${CONDITIONS_FILE}`) : undefined;
      const probeGateway = file.framing === WITH_FRAMING ? shown(root, commit, `${candidate}/provenance/${PROBE_GATEWAY_FILE}`) : undefined;
      // Et les journaux d'accès de la pile fournie (#315).
      const stackLogs: Record<string, string> = {};
      for (const name of file.framing === WITH_FRAMING ? Object.values(STACK_LOGS) : []) {
        const log = shown(root, commit, `${candidate}/provenance/${name}`);
        if (log !== undefined) stackLogs[name] = log;
      }
      return { ...(file.framing === WITH_FRAMING ? { stackLogs } : {}), ...(conditions === undefined ? {} : { conditions }), ...(probeGateway === undefined ? {} : { probeGateway }), ...(toolLog === undefined ? {} : { toolLog }), ...(agentRun === undefined ? {} : { agentRun }), ...(text === undefined ? {} : { journal: text }), ...(gateway === undefined ? {} : { gateway }), ...(rollout === undefined ? {} : { rollout }) };
    },
    interruptions,
  };
}
