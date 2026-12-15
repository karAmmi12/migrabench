// Liste blanche des fichiers de score/ qui peuvent changer entre G1 et G2
// (spec 07, « Les trois protections du verdict », point 1, ADR 0016 ; revue
// de conception de #325, validée par Karim le 15/12).
//
// - A1 : chaque commit depuis G1, branches des PR comprises. Un commit
//   ordinaire se compare à son parent ; une fusion, seulement sur ce qu'elle
//   change par rapport à tous ses parents (`--cc` : une résolution de
//   conflit). Un changement annulé dans la même PR échoue donc aussi.
// - A2 : hors les deux corrections admises par la campagne AS-IS (#270, #272),
//   lues dans son fichier publié : la fusion et les commits de sa branche.
// - A3 : hors la base d'avis Maven, changée seulement.
// - A4 : sans détection des déplacements : l'ancien chemin et le nouveau
//   doivent tous deux être dans la liste.
// - A5 (option b, modification de la spec 07 du 15/12) : les fichiers hors de
//   score/ qu'importe le score à l'exécution, sauf runner/agents/ et
//   runner/agent-run/, ne changent pas non plus.
// - A6 : un historique incomplet échoue, jamais « rien à contrôler ».
// - A7 : jusqu'à la tête tant que G2 n'existe pas ; le ticket de G2 bornera la
//   plage à G2.
//
// Ce fichier est hors de score/ : ce ticket ne change pas score/. Ajouter un
// fichier à la liste rouvre la spec.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

export const G1 = "e86130b96994b9d8d1f2adc5dd0dc110d9749825";
export const AS_IS_CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";
export const ADMITTED_PRS = [270, 272] as const;

export const SCORE_ALLOWLIST = [
  // Gel et campagnes.
  "score/freeze.ts",
  "score/freeze-git.ts",
  "score/configuration.ts",
  "score/configuration-git.ts",
  "score/campaign-file.ts",
  "score/campaign-checks.ts",
  "score/kit-campaign.ts",
  "score/calibration-runs.ts",
  "score/calibration-runs-git.ts",
  // Relevés du cadrage.
  "score/conditions.ts",
  "score/framing-usage.ts",
  "score/cost.ts",
  "score/tool-profile.ts",
] as const;

// Base d'avis Maven, refigée en décembre (score/freeze.ts, REFROZEN_DATABASES).
export const ADVISORY_DATABASES = ["score/maven/db.json"] as const;

// Fichiers hors de score/ qu'importe le score à l'exécution, même
// indirectement (A5). Un test vérifie que c'est la fermeture des imports à la
// tête (outsideImports).
export const IMPORTED_OUTSIDE_SCORE = [
  "gates/audit.ts",
  "gates/osv-db.ts",
  "gates/raw.ts",
  "gates/result.ts",
  "gates/tool-missing.ts",
  "gates/tsc.ts",
  "oracle/collect.ts",
  "runner/build-outcome.ts",
  "runner/build.ts",
  "runner/candidate-content.ts",
  "runner/container-user.ts",
  "runner/resource-usage.ts",
  "shared/digest.ts",
  "shared/docker-timeouts.ts",
  "shared/process.ts",
  "shared/root.ts",
] as const;

// Code qui écrit measure.json, dont le score lit les champs : la fermeture
// des imports à l'exécution de runner/measure.ts, hors de gates/, oracle/ et
// score/, qui sont gelés ou surveillés à part (revue de #329, modification de
// la spec 07 du 15/12). runner/verdict.ts y écrit la catégorie d'un run, donc
// k ; score/ ne l'importe que pour ses types. oracle.json, l'autre fichier de
// mesure que lit le score, est écrit par oracle/. Un test vérifie que la liste
// suit les imports (measureWriters).
export const MEASURE_WRITERS = [
  "runner/access-log.ts",
  "runner/build-outcome.ts",
  "runner/build.ts",
  "runner/calibration-inputs.ts",
  "runner/calibration-results.ts",
  "runner/calibration.ts",
  "runner/candidate-compose.ts",
  "runner/candidate-content.ts",
  "runner/candidate-runtime.ts",
  "runner/candidate-start.ts",
  "runner/candidate-usage-probe.ts",
  "runner/candidate-usage.ts",
  "runner/container-user.ts",
  "runner/contract-phase.ts",
  "runner/contract.ts",
  "runner/counted-facts.ts",
  "runner/counted.ts",
  "runner/interruption.ts",
  "runner/limits.ts",
  "runner/measure-id.ts",
  "runner/measure-record.ts",
  "runner/measure.ts",
  "runner/paths.ts",
  "runner/phase-tracker.ts",
  "runner/resource-usage.ts",
  "runner/verdict.ts",
  "runner/witness.ts",
  "scripts/users.ts",
  "shared/bench-browser.ts",
  "shared/bench-lock.ts",
  "shared/browser-token.ts",
  "shared/digest.ts",
  "shared/docker-timeouts.ts",
  "shared/internal-api.ts",
  "shared/process.ts",
  "shared/root.ts",
  "shared/seam-a-marker.ts",
] as const;

// Code de l'agent, qui change entre G1 et G2 (spec 07) : hors de la fermeture.
export const OPEN_OUTSIDE_SCORE = ["runner/agents/", "runner/agent-run/"] as const;

export interface Change {
  // Lettre de `--name-status`, une par parent pour une fusion (`--cc`).
  status: string;
  path: string;
}

export interface AllowlistHistory {
  shallow: boolean;
  head: string;
  hasCommit: (commit: string) => boolean;
  isAncestor: (ancestor: string, descendant: string) => boolean;
  // Commits de `from..to` qui changent un chemin surveillé, du plus ancien au
  // plus récent, avec ces chemins.
  commits: (from: string, to: string, paths: readonly string[]) => { commit: string; changes: Change[] }[];
  // Une fusion et les commits de sa branche (`fusion^1..fusion`) ; un commit
  // ordinaire seul.
  branchOf: (commit: string) => string[];
}

export interface AdmittedFix {
  commit: string;
  pr: number;
}

export interface AllowlistReport {
  // Commits qui changent un chemin surveillé, exclus compris.
  examined: string[];
  excluded: string[];
}

export class AllowlistError extends Error {
  override name = "AllowlistError";
}

const allowed = new Set<string>(SCORE_ALLOWLIST);
const advisory = new Set<string>(ADVISORY_DATABASES);

export function checkScoreAllowlist(history: AllowlistHistory, admitted: readonly AdmittedFix[]): AllowlistReport {
  if (history.shallow) throw new AllowlistError("The repository is shallow: the commits since G1 cannot all be read (fetch-depth: 0)");
  if (!history.hasCommit(G1)) throw new AllowlistError(`G1 ${G1} is not in the repository`);
  if (!history.isAncestor(G1, history.head)) throw new AllowlistError(`G1 ${G1} is not an ancestor of ${history.head}`);
  const prs = admitted.map(({ pr }) => pr).toSorted((a, b) => a - b);
  if (JSON.stringify(prs) !== JSON.stringify(ADMITTED_PRS)) throw new AllowlistError(`The admitted fixes are PR ${prs.join(", ")}, where ${ADMITTED_PRS.join(", ")} are expected`);
  const excluded: string[] = [];
  for (const { commit, pr } of admitted) {
    if (!history.hasCommit(commit)) throw new AllowlistError(`Admitted fix ${commit} (PR ${pr}) is not in the repository`);
    if (!history.isAncestor(G1, commit) || !history.isAncestor(commit, history.head)) throw new AllowlistError(`Admitted fix ${commit} (PR ${pr}) is not between G1 ${G1} and ${history.head}`);
    excluded.push(...history.branchOf(commit));
  }
  const skip = new Set(excluded);
  const commits = history.commits(G1, history.head, ["score/", ...new Set([...IMPORTED_OUTSIDE_SCORE, ...MEASURE_WRITERS])]);
  if (commits.length === 0) throw new AllowlistError(`No commit changes score/ since G1 ${G1}: the history is incomplete, since the admitted fixes do`);
  for (const { commit, changes } of commits) {
    if (skip.has(commit)) continue;
    for (const { status, path } of changes) {
      if (allowed.has(path)) continue;
      if (advisory.has(path) && /^M+$/.test(status)) continue;
      throw new AllowlistError(`Commit ${commit} changes ${path} (${status}) between G1 and G2: only the files of the allowlist may change (spec 07)`);
    }
  }
  return { examined: commits.map(({ commit }) => commit), excluded };
}

export function readAdmittedFixes(root: string): AdmittedFix[] {
  const campaign = JSON.parse(readFileSync(join(root, AS_IS_CAMPAIGN), "utf8")) as { admittedFixes?: AdmittedFix[] };
  return (campaign.admittedFixes ?? []).map(({ commit, pr }) => ({ commit, pr }));
}

function run(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function out(root: string, args: readonly string[]): string {
  const result = run(root, args);
  if (result.status !== 0) throw new AllowlistError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

export function scoreAllowlistHistory(root: string): AllowlistHistory {
  return {
    shallow: out(root, ["rev-parse", "--is-shallow-repository"]).trim() === "true",
    head: out(root, ["rev-parse", "HEAD"]).trim(),
    hasCommit: (commit) => run(root, ["cat-file", "-e", `${commit}^{commit}`]).status === 0,
    isAncestor: (ancestor, descendant) => {
      const { status, stderr } = run(root, ["merge-base", "--is-ancestor", ancestor, descendant]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new AllowlistError(`Git cannot tell whether ${descendant} descends from ${ancestor}: ${stderr.trim()}`);
    },
    commits: (from, to, paths) => {
      // --full-history : sans elle, Git élague une branche dont la fusion ne
      // change rien aux chemins, et un changement annulé dans la même PR
      // passerait (A1).
      const stdout = out(root, ["log", "--full-history", "--no-renames", "--cc", "--name-status", "--format=@%H", `${from}..${to}`, "--", ...paths]);
      const found: { commit: string; changes: Change[] }[] = [];
      for (const line of stdout.split("\n")) {
        if (line.startsWith("@")) found.push({ commit: line.slice(1), changes: [] });
        else if (line !== "") {
          const [status, path] = line.split("\t");
          if (status === undefined || path === undefined) throw new AllowlistError(`Unexpected line of git log: ${line}`);
          found.at(-1)?.changes.push({ status, path });
        }
      }
      return found.filter(({ changes }) => changes.length > 0).reverse();
    },
    branchOf: (commit) => {
      const parents = out(root, ["rev-list", "--parents", "-n", "1", commit]).trim().split(" ").slice(1);
      if (parents.length < 2) return [commit];
      return out(root, ["rev-list", `${commit}^1..${commit}`]).trim().split("\n");
    },
  };
}

// Fermeture des imports à l'exécution de `entries`. Un `import type` ou un
// `export type` n'est pas suivi : il n'existe plus à l'exécution. Un import nu
// (paquet npm) n'est pas un fichier du dépôt.
function runtimeClosure(root: string, entries: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue = [...entries];
  const pattern = /^\s*(?:import|export)\s+(type\s+)?(?:[^";]*?\sfrom\s+)?"(\.{1,2}\/[^"]+)"|import\(\s*"(\.{1,2}\/[^"]+)"\s*\)/gm;
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!existsSync(join(root, file))) throw new AllowlistError(`${file} is imported and does not exist`);
    if (!file.endsWith(".ts")) continue;
    for (const match of readFileSync(join(root, file), "utf8").matchAll(pattern)) {
      if (match[1] !== undefined) continue;
      const target = match[2] ?? match[3];
      if (target !== undefined) queue.push(normalize(join(dirname(file), target)));
    }
  }
  return [...seen].toSorted();
}

const open = (file: string) => OPEN_OUTSIDE_SCORE.some((prefix) => file.startsWith(prefix));

// Fichiers hors de score/ qu'importe score/ à l'exécution (A5), sous-dossiers
// de score/ compris.
export function outsideImports(root: string): string[] {
  const entries = (readdirSync(join(root, "score"), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => `score/${name}`);
  return runtimeClosure(root, entries).filter((file) => !file.startsWith("score/") && !open(file));
}

// Code qui écrit measure.json : runner/measure.ts et ce qu'il importe à
// l'exécution, hors de gates/, oracle/ et score/.
export function measureWriters(root: string): string[] {
  return runtimeClosure(root, ["runner/measure.ts"]).filter((file) => !["gates/", "oracle/", "score/"].some((prefix) => file.startsWith(prefix)) && !open(file));
}

if (import.meta.main) {
  const root = process.cwd();
  const report = checkScoreAllowlist(scoreAllowlistHistory(root), readAdmittedFixes(root));
  console.log(`Allowlist of score/ holds from G1 ${G1}: ${report.examined.length} commits examined, ${report.excluded.length} excluded (PR ${ADMITTED_PRS.join(", ")}).`);
  for (const commit of report.examined) console.log(`${commit}${report.excluded.includes(commit) ? " (admitted fix)" : ""}`);
}
