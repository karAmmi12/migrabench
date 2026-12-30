// Liste blanche des fichiers de score/ qui peuvent changer entre G1 et G2, et
// chemins de mesure gelés avec eux (spec 07, « Les trois protections du
// verdict », point 1, ADR 0016 ; revue de conception de #325, validée par
// Karim le 15/12 ; modifications de la spec 07 du 15/12 et du 16/12).
//
// Modèle de menace (modification du 16/12) : la liste blanche arrête un
// changement accidentel ou fait par un agent entre G1 et G2, pas un
// contournement délibéré du propriétaire du dépôt ; la relecture humaine des
// PR couvre celui-ci.
//
// - A1 : chaque commit depuis G1, branches des PR comprises. Un commit
//   ordinaire se compare à son parent : tout changement d'un chemin surveillé
//   hors de la liste échoue. Une fusion se compare à chacun de ses parents
//   (`-m`) : un chemin qu'elle change par rapport à l'un d'eux doit avoir une
//   version légitime, celle des ancres (G1, une correction admise) les plus
//   récentes qu'elle contient. Une fusion qui restaure une version d'avant G1
//   échoue donc, même identique à l'un de ses parents.
// - A2 : hors les deux corrections admises par la campagne AS-IS (#270, #272),
//   épinglées ici et relues dans son fichier publié : la fusion et les commits
//   de sa branche. Et hors #296 (#293), fusionnée avant le commit du banc de
//   la campagne AS-IS, pour ses seuls chemins de mesure.
// - A3 : hors les bases d'avis, modifiées seulement.
// - A4 : sans détection des déplacements : l'ancien chemin et le nouveau
//   doivent tous deux être permis.
// - A5 : les fichiers hors des dossiers surveillés qu'importent à
//   l'exécution le score, les portes, l'oracle et le chemin de mesure
//   (WATCHED_IMPORTS, lus sur l'arbre syntaxique, scripts/runtime-imports.ts),
//   et les entrées de package-lock.json des paquets qu'ils importent.
// - La branche measure de runner/cli.ts (scripts/measure-branch.ts) : sa
//   version est l'empreinte de cette seule branche, épinglée ; le reste du
//   fichier change librement (relecture ciblée de Gemini sur 1321027).
// - A6 : un historique incomplet échoue, jamais « rien à contrôler ».
// - A7 : jusqu'à la tête tant que G2 n'existe pas ; le ticket de G2 bornera la
//   plage à G2.
//
// Ce fichier est hors de score/ : ce ticket ne change pas score/. Ajouter un
// fichier à la liste blanche rouvre la spec. La PR de G2 liste tout
// changement de ce fichier, de scripts/runtime-imports.ts, de
// scripts/measure-branch.ts, de tests/verdict/
// et du workflow des tests (.github/workflows/tests.yml) depuis la PR de #325.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MEASURE_CLI, measureBranchVersion } from "./measure-branch.ts";

export const G1 = "e86130b96994b9d8d1f2adc5dd0dc110d9749825";
export const AS_IS_CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";

// Corrections admises par la campagne AS-IS, épinglées : son fichier publié
// doit dire les mêmes.
export const ADMITTED_FIXES = [
  { pr: 270, commit: "55778c98d140407fd8d12d78752b206c63caacf5" },
  { pr: 272, commit: "1c8dfb46d042e2a99d01e0a2a4c3de4615d27f7f" },
] as const;

// Changements des chemins de mesure entre G1 et le commit du banc de la
// campagne AS-IS (fcd6236), qui a mesuré avec eux : leur fusion et les
// commits de sa branche, pour ces seuls chemins.
export const BEFORE_AS_IS_CAMPAIGN = [
  {
    pr: 296,
    commit: "df5e1a2cf76780572ff0669e2701c8170bfec5e0",
    paths: [".github/workflows/measures.yml", "scripts/candidate-input.ts", "scripts/measure-cases.ts", "scripts/run-measure-case.ts"],
  },
] as const;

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

// Bases d'avis, refigées en décembre (score/freeze.ts, REFROZEN_DATABASES) :
// permises si elles sont modifiées, jamais ajoutées ni supprimées.
export const ADVISORY_DATABASES = ["score/maven/db.json", "gates/tools/osv/db.json"] as const;

// Dossiers et fichiers surveillés entiers.
export const WATCHED_PATHS = [
  "score/",
  "gates/",
  "oracle/",
  "fixtures/legacy-app/",
  "prompts/as-is/",
  "runner/schemas/",
  "fixtures/runtime-image/",
  "fixtures/users.json",
  "docker-compose.yml",
  ".github/workflows/measures.yml",
  // Relecture ciblée de Gemini sur 1321027 : les variables de la pile, le
  // service d'archive, la passerelle du navigateur et les candidats de
  // référence et d'étalonnage.
  ".env",
  "fixtures/archive-service/",
  "fixtures/browser/",
  "fixtures/reference-candidate/",
  "fixtures/calibration-candidate/",
] as const;

// Racines des imports surveillés : tout fichier .ts de score/, gates/ et
// oracle/, le chemin de mesure (runner/measure-command.ts, sorti de
// runner/cli.ts) et le script que lance le workflow des mesures.
export const IMPORT_ROOT_DIRECTORIES = ["score", "gates", "oracle"] as const;
export const IMPORT_ROOT_FILES = ["runner/measure-command.ts", "scripts/run-measure-case.ts"] as const;

// Fichiers hors des dossiers surveillés qu'importent les racines à
// l'exécution, même indirectement. Un test vérifie que c'est la fermeture
// des imports à la tête. runner/agents/ et runner/agent-run/, qui changent
// entre G1 et G2, n'y sont pas : aucun fichier surveillé ne les importe.
export const WATCHED_IMPORTS = [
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
  "runner/measure-command.ts",
  "runner/measure-id.ts",
  "runner/measure-record.ts",
  "runner/measure.ts",
  "runner/paths.ts",
  "runner/phase-tracker.ts",
  "runner/resource-usage.ts",
  "runner/verdict.ts",
  "runner/witness.ts",
  "scripts/candidate-input.ts",
  "scripts/counted-provenance.ts",
  "scripts/measure-cases.ts",
  "scripts/measure-process.ts",
  "scripts/run-measure-case.ts",
  "scripts/start-report.ts",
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

// Les `createRequire` des fichiers surveillés, là avant G1 dans des dossiers
// gelés : ils résolvent @axe-core/playwright (et axe-core par lui), lighthouse
// et @playwright/test, paquets surveillés. Toute autre forme d'import que
// l'arbre syntaxique ne suit pas fait échouer le test de la fermeture.
export const KNOWN_REFUSALS = [
  "gates/accessibility.ts: createRequire",
  "gates/accessibility.ts: createRequire",
  "gates/accessibility.ts: createRequire",
  "gates/lighthouse.ts: createRequire",
  "gates/lighthouse.ts: createRequire",
  "oracle/browser-versions.ts: createRequire",
  "oracle/browser-versions.ts: createRequire",
] as const;

// Paquets npm qu'importent les fichiers surveillés : leurs entrées de
// package-lock.json, et celles de leurs dépendances (axe-core, playwright,
// playwright-core…), ne changent pas. Un test vérifie que ce sont les paquets
// de la fermeture des imports.
export const MEASURE_PACKAGES = ["@axe-core/playwright", "@balena/dockerignore", "@playwright/test", "ajv", "lighthouse", "puppeteer-core", "typescript"] as const;
export const PACKAGE_LOCK = "package-lock.json";

// Fichiers surveillés créés après G1 par la PR de #325, à leur seule version
// permise (empreinte Git de leur contenu, `git hash-object`) : toute autre
// version échoue.
// runner/cli.ts, sorti de la mesure par la même PR, à l'empreinte de sa seule
// branche measure (`node scripts/measure-branch.ts`).
// scripts/candidate-input.ts, étendu au candidat du témoin de compte par la PR
// de préparation de #316 (modification de la spec 07 du 30/12) : il choisit le
// dossier à mesurer, sans rien calculer.
export const PINNED_VERSIONS: Readonly<Record<string, readonly string[]>> = {
  "runner/measure-command.ts": ["c3d0986f66be6687a060412b5d1d99e215de028f"],
  "scripts/candidate-input.ts": ["dbe484e7967e60948d5878e85e699ada58c413a4"],
  [MEASURE_CLI]: ["measure-branch:a4343d247d3dd714bbaf82146d701a0e5badfb0e49467bbc24d6163a2abce394"],
};

export interface Change {
  // Lettres de `--name-status`, une par parent qui diffère pour une fusion
  // (`-m`).
  status: string;
  path: string;
}

export interface HistoryCommit {
  commit: string;
  parents: string[];
  changes: Change[];
}

export interface AllowlistHistory {
  shallow: boolean;
  head: string;
  hasCommit: (commit: string) => boolean;
  isAncestor: (ancestor: string, descendant: string) => boolean;
  // Commits de `from..to` qui changent un chemin surveillé par rapport à l'un
  // de leurs parents, du plus ancien au plus récent, avec ces chemins.
  commits: (from: string, to: string, paths: readonly string[]) => HistoryCommit[];
  // Une fusion et les commits de sa branche (`fusion^1..fusion`) ; un commit
  // ordinaire seul.
  branchOf: (commit: string) => string[];
  // Version d'un chemin à un commit : l'empreinte Git de son contenu, null
  // s'il n'existe pas ; pour package-lock.json, les entrées des paquets de
  // mesure et de leurs dépendances ; pour runner/cli.ts, l'empreinte de sa
  // branche measure.
  version: (commit: string, path: string) => string | null;
}

export interface AdmittedFix {
  commit: string;
  pr: number;
}

export interface AsIsCampaign {
  benchCommit: string;
  admittedFixes: AdmittedFix[];
}

export interface AllowlistReport {
  // Commits qui changent un chemin surveillé, exclus compris.
  examined: string[];
  // Corrections admises et leurs branches.
  excluded: string[];
  // Branche de #296, avant la campagne AS-IS, pour ses chemins de mesure.
  beforeCampaign: string[];
}

export class AllowlistError extends Error {
  override name = "AllowlistError";
}

const allowed = new Set<string>(SCORE_ALLOWLIST);
const advisory = new Set<string>(ADVISORY_DATABASES);

export function watchedPaths(): string[] {
  return [...new Set<string>([...WATCHED_PATHS, ...WATCHED_IMPORTS, PACKAGE_LOCK, MEASURE_CLI])];
}

export function checkScoreAllowlist(history: AllowlistHistory, campaign: AsIsCampaign): AllowlistReport {
  if (history.shallow) throw new AllowlistError("The repository is shallow: the commits since G1 cannot all be read (fetch-depth: 0)");
  if (!history.hasCommit(G1)) throw new AllowlistError(`G1 ${G1} is not in the repository`);
  if (!history.isAncestor(G1, history.head)) throw new AllowlistError(`G1 ${G1} is not an ancestor of ${history.head}`);
  const read = campaign.admittedFixes.map(({ commit, pr }) => ({ pr, commit })).toSorted((a, b) => a.pr - b.pr);
  if (JSON.stringify(read) !== JSON.stringify(ADMITTED_FIXES)) throw new AllowlistError(`The admitted fixes of ${AS_IS_CAMPAIGN} are ${JSON.stringify(read)}, where ${JSON.stringify(ADMITTED_FIXES)} are pinned`);
  const between = (commit: string, pr: number) => {
    if (!history.hasCommit(commit)) throw new AllowlistError(`Admitted change ${commit} (PR ${pr}) is not in the repository`);
    if (!history.isAncestor(G1, commit) || !history.isAncestor(commit, history.head)) throw new AllowlistError(`Admitted change ${commit} (PR ${pr}) is not between G1 ${G1} and ${history.head}`);
  };
  const excluded: string[] = [];
  for (const { commit, pr } of ADMITTED_FIXES) {
    between(commit, pr);
    excluded.push(...history.branchOf(commit));
  }
  const skip = new Set(excluded);
  const beforeCampaign = new Map<string, Set<string>>();
  for (const { commit, pr, paths } of BEFORE_AS_IS_CAMPAIGN) {
    between(commit, pr);
    if (!history.isAncestor(commit, campaign.benchCommit)) throw new AllowlistError(`Admitted change ${commit} (PR ${pr}) is not before the bench commit ${campaign.benchCommit} of the AS-IS campaign`);
    for (const member of history.branchOf(commit)) beforeCampaign.set(member, new Set(paths));
  }
  // Les versions légitimes d'un chemin dans une fusion : les siennes aux
  // ancres les plus récentes que contient la fusion.
  const anchors = [G1, ...ADMITTED_FIXES.map(({ commit }) => commit), ...BEFORE_AS_IS_CAMPAIGN.map(({ commit }) => commit)];
  const legitimate = (commit: string, path: string) => {
    const reached = anchors.filter((anchor) => history.isAncestor(anchor, commit));
    const latest = reached.filter((anchor) => !reached.some((other) => other !== anchor && history.isAncestor(anchor, other)));
    return new Set(latest.map((anchor) => history.version(anchor, path)));
  };
  const commits = history.commits(G1, history.head, watchedPaths());
  if (commits.length === 0) throw new AllowlistError(`No commit changes score/ since G1 ${G1}: the history is incomplete, since the admitted fixes do`);
  for (const { commit, parents, changes } of commits) {
    if (skip.has(commit)) continue;
    for (const { status, path } of changes) {
      if (allowed.has(path)) continue;
      if (advisory.has(path) && /^M+$/.test(status)) continue;
      if (beforeCampaign.get(commit)?.has(path) === true) continue;
      const version = history.version(commit, path);
      // package-lock.json changé sans les entrées des paquets de mesure,
      // runner/cli.ts sans sa branche measure.
      if ((path === PACKAGE_LOCK || path === MEASURE_CLI) && parents.every((parent) => history.version(parent, path) === version)) continue;
      if (version !== null && PINNED_VERSIONS[path]?.includes(version) === true) continue;
      if (parents.length > 1 && legitimate(commit, path).has(version)) continue;
      const what = path === PACKAGE_LOCK ? `the entries of the measure packages in ${PACKAGE_LOCK}` : path === MEASURE_CLI ? `the measure branch of ${MEASURE_CLI} (${version})` : `${path} (${status})`;
      throw new AllowlistError(`Commit ${commit} changes ${what} between G1 and G2: only the files of the allowlist may change (spec 07)`);
    }
  }
  return { examined: commits.map(({ commit }) => commit), excluded, beforeCampaign: [...beforeCampaign.keys()] };
}

export function readAsIsCampaign(root: string): AsIsCampaign {
  const campaign = JSON.parse(readFileSync(join(root, AS_IS_CAMPAIGN), "utf8")) as { benchCommit: string; admittedFixes?: AdmittedFix[] };
  return { benchCommit: campaign.benchCommit, admittedFixes: (campaign.admittedFixes ?? []).map(({ commit, pr }) => ({ commit, pr })) };
}

interface LockFile {
  packages: Record<string, { version?: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string> }>;
}

// Entrées de package-lock.json des paquets `names` et de leurs dépendances
// (ordinaires, optionnelles et pairs), résolues comme npm : d'abord sous le
// dossier du paquet qui les demande, puis en remontant.
export function lockEntries(lock: LockFile, names: readonly string[]): Record<string, unknown> {
  const found = new Map<string, unknown>();
  const resolve = (from: string, name: string): string | undefined => {
    let base = from;
    for (;;) {
      const candidate = `${base === "" ? "" : `${base}/`}node_modules/${name}`;
      if (lock.packages[candidate] !== undefined) return candidate;
      if (base === "") return undefined;
      const index = base.lastIndexOf("/node_modules/");
      base = index < 0 ? "" : base.slice(0, index);
    }
  };
  const queue = names.map((name) => {
    const path = resolve("", name);
    if (path === undefined) throw new AllowlistError(`${PACKAGE_LOCK} has no entry for measure package ${name}`);
    return path;
  });
  while (queue.length > 0) {
    const path = queue.pop() as string;
    if (found.has(path)) continue;
    const entry = lock.packages[path];
    found.set(path, entry);
    const dependencies = { ...entry?.dependencies, ...entry?.optionalDependencies, ...entry?.peerDependencies };
    for (const name of Object.keys(dependencies)) {
      // Une dépendance optionnelle ou un pair absents ne sont pas installés.
      const resolved = resolve(path, name);
      if (resolved !== undefined) queue.push(resolved);
    }
  }
  return Object.fromEntries([...found].toSorted(([a], [b]) => a.localeCompare(b)));
}

function run(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function out(root: string, args: readonly string[]): string {
  const result = run(root, args);
  if (result.status !== 0) throw new AllowlistError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

export function scoreAllowlistHistory(root: string): AllowlistHistory {
  const trees = new Map<string, Map<string, string>>();
  const derived = new Map<string, string>();
  const tree = (commit: string) => {
    let found = trees.get(commit);
    if (found === undefined) {
      found = new Map();
      for (const line of out(root, ["ls-tree", "-r", "--full-tree", commit]).split("\n")) {
        const match = /^\S+ \S+ (\S+)\t(.+)$/.exec(line);
        if (match !== null) found.set(match[2] as string, match[1] as string);
      }
      trees.set(commit, found);
    }
    return found;
  };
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
      // passerait (A1). -m : une fusion se compare à chacun de ses parents ;
      // `--cc` tait un chemin identique à l'un d'eux.
      const stdout = out(root, ["log", "--full-history", "--no-renames", "-m", "--name-status", "--format=@%H %P", `${from}..${to}`, "--", ...paths]);
      const found = new Map<string, HistoryCommit>();
      let current: HistoryCommit | undefined;
      for (const line of stdout.split("\n")) {
        if (line.startsWith("@")) {
          const [commit, ...parents] = line.slice(1).split(" ") as [string, ...string[]];
          current = found.get(commit) ?? { commit, parents, changes: [] };
          found.set(commit, current);
        } else if (line !== "") {
          const [status, path] = line.split("\t");
          if (status === undefined || path === undefined || current === undefined) throw new AllowlistError(`Unexpected line of git log: ${line}`);
          const known = current.changes.find((change) => change.path === path);
          if (known === undefined) current.changes.push({ status, path });
          else known.status += status;
        }
      }
      return [...found.values()].filter(({ changes }) => changes.length > 0).reverse();
    },
    branchOf: (commit) => {
      const parents = out(root, ["rev-list", "--parents", "-n", "1", commit]).trim().split(" ").slice(1);
      if (parents.length < 2) return [commit];
      return out(root, ["rev-list", `${commit}^1..${commit}`]).trim().split("\n");
    },
    version: (commit, path) => {
      const blob = tree(commit).get(path) ?? null;
      if ((path !== PACKAGE_LOCK && path !== MEASURE_CLI) || blob === null) return blob;
      const key = `${path}:${blob}`;
      let value = derived.get(key);
      if (value === undefined) {
        const text = out(root, ["cat-file", "blob", blob]);
        value = path === PACKAGE_LOCK ? JSON.stringify(lockEntries(JSON.parse(text) as LockFile, MEASURE_PACKAGES)) : measureBranchVersion(text);
        derived.set(key, value);
      }
      return value;
    },
  };
}

// Racines des imports surveillés, dans l'arbre de `root`.
export function importRoots(root: string): string[] {
  const under = (directory: string) => (readdirSync(join(root, directory), { recursive: true }) as string[]).filter((name) => name.endsWith(".ts")).map((name) => `${directory}/${name}`);
  return [...IMPORT_ROOT_DIRECTORIES.flatMap(under), ...IMPORT_ROOT_FILES].toSorted();
}

if (import.meta.main) {
  const root = process.cwd();
  const report = checkScoreAllowlist(scoreAllowlistHistory(root), readAsIsCampaign(root));
  console.log(`Allowlist of score/ holds from G1 ${G1}: ${report.examined.length} commits examined, ${report.excluded.length} excluded (PR ${ADMITTED_FIXES.map(({ pr }) => pr).join(", ")}).`);
  for (const commit of report.examined) console.log(`${commit}${report.excluded.includes(commit) ? " (admitted fix)" : report.beforeCampaign.includes(commit) ? " (before the AS-IS campaign, its measure paths only)" : ""}`);
}
