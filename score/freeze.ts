// Gel des critères d'une campagne `campaign/2` (spec de l'étape 6, « Les
// quatre phases » ; revue de conception de #233, points G2 à G4, validée par
// Karim le 04/12).
//
// - G2 : le commit de gel suit les déclarations (score/hypothesis.json et
//   chaque configuration), précède strictement le commit qui ajoute chaque
//   run et chaque relevé, et précède le commit du banc de la campagne. Après
//   lui, un commit qui change gates/, oracle/ ou score/ doit être une
//   correction admise, listée par le fichier de campagne, sauf les deux bases
//   d'avis refigées en phase D. Le score ne peut pas vérifier qu'une
//   correction ne s'appuie sur aucun candidat : la PR le dit (limite).
// - G3 : le legacy et le kit ne changent plus après le gel, aucune correction
//   admise ne les touche.
// - G4 : une mesure comptée d'une référence ou d'un run de la campagne, à un
//   autre commit du banc qui suit le gel, est une mesure d'une phase D
//   abandonnée : elle est listée, sinon recommencer la phase D en silence
//   permettrait de choisir ses mesures.
//
// Fonction pure sur un historique donné ; freezeHistory le lit dans Git (il
// faut l'historique complet : en CI, `fetch-depth: 0`).
import { spawnSync } from "node:child_process";
import type { CampaignFile, VersionedMeasure } from "./campaign-file.ts";
import { ScoreError } from "./input.ts";
import { benchCommit, REFERENCE_CANDIDATE } from "./profile.ts";

export const FROZEN_PATHS = ["gates/", "oracle/", "score/", "fixtures/legacy-app/", "prompts/as-is/"] as const;
// Chemins gelés qu'aucune correction admise ne change (G3).
export const NEVER_ADMITTED = ["fixtures/legacy-app/", "prompts/as-is/"] as const;
// Bases d'avis npm et Maven, refigées en phase D (spec, phase D, étape 1).
export const REFROZEN_DATABASES = ["gates/tools/osv/db.json", "score/maven/db.json"] as const;

export interface FreezeHistory {
  isAncestor: (ancestor: string, descendant: string) => boolean;
  // Commits de `from..to` qui changent un fichier sous `paths`, avec ces
  // fichiers.
  changes: (from: string, to: string, paths: readonly string[]) => { commit: string; files: string[] }[];
}

export interface FreezeInputs {
  campaign: CampaignFile;
  // Dernier commit de score/hypothesis.json.
  hypothesisCommit: string;
  configurations: {
    id: string;
    // Dernier commit qui change un champ déclaré (score/configuration.ts).
    declarationCommit: string;
    // Commits qui ajoutent ses runs et ses relevés.
    added: string[];
    // Ses runs, comptés ou substitués.
    candidates: string[];
  }[];
  versioned: readonly VersionedMeasure[];
}

const under = (file: string, paths: readonly string[]) => paths.some((path) => file.startsWith(path));

export function checkCriteriaFreeze({ campaign, hypothesisCommit, configurations, versioned }: FreezeInputs, history: FreezeHistory): void {
  const freeze = campaign.criteriaFreeze;
  if (freeze === undefined) throw new ScoreError("The campaign gives no commit of the criteria freeze");
  const bench = campaign.benchCommit;
  if (!history.isAncestor(freeze, bench)) throw new ScoreError(`The criteria freeze ${freeze} is not an ancestor of the bench commit ${bench}`);
  if (!history.isAncestor(hypothesisCommit, freeze)) throw new ScoreError(`The last commit of score/hypothesis.json, ${hypothesisCommit}, does not precede the criteria freeze ${freeze}`);
  for (const { id, declarationCommit, added } of configurations) {
    if (!history.isAncestor(declarationCommit, freeze)) throw new ScoreError(`The declaration of configuration ${id}, in ${declarationCommit}, does not precede the criteria freeze ${freeze}`);
    for (const commit of added) {
      if (commit === freeze || !history.isAncestor(freeze, commit)) throw new ScoreError(`The criteria freeze ${freeze} does not precede ${commit}, which adds a run or a record of configuration ${id}`);
    }
  }

  // G2, G3 : ce qui change après le gel.
  const admitted = new Set((campaign.admittedFixes ?? []).map(({ commit }) => commit));
  const changing = new Set<string>();
  for (const { commit, files } of history.changes(freeze, bench, FROZEN_PATHS)) {
    const frozen = files.filter((file) => under(file, FROZEN_PATHS) && !(REFROZEN_DATABASES as readonly string[]).includes(file));
    if (frozen.length === 0) continue;
    changing.add(commit);
    const never = frozen.filter((file) => under(file, NEVER_ADMITTED));
    if (never.length > 0) throw new ScoreError(`Commit ${commit} changes ${never.join(", ")}, which no fix may change after the criteria freeze`);
    if (!admitted.has(commit)) throw new ScoreError(`Commit ${commit} changes ${frozen.join(", ")} after the criteria freeze ${freeze}, and is not an admitted fix of the campaign`);
  }
  for (const commit of admitted) {
    if (!changing.has(commit)) throw new ScoreError(`Admitted fix ${commit} changes nothing frozen between the criteria freeze ${freeze} and the bench commit ${bench}`);
  }

  // G4 : les mesures d'une phase D abandonnée.
  const groups = campaign.abandoned ?? [];
  for (const group of groups) {
    if (group.benchCommit === bench || !history.isAncestor(group.benchCommit, bench) || !history.isAncestor(freeze, group.benchCommit)) {
      throw new ScoreError(`Abandoned measures of bench commit ${group.benchCommit} are not between the criteria freeze ${freeze} and the bench commit ${bench}`);
    }
    if (!history.isAncestor(group.benchCommit, group.fix) || !history.isAncestor(group.fix, bench)) throw new ScoreError(`The fix ${group.fix} of abandoned measures is not between their bench commit ${group.benchCommit} and ${bench}`);
  }
  const listed = new Set(groups.flatMap(({ measures }) => measures));
  const candidates = new Set([REFERENCE_CANDIDATE, ...configurations.flatMap(({ candidates: runs }) => runs)]);
  for (const { path, input } of versioned) {
    const { measure } = input;
    if (!measure.counted || !candidates.has(measure.candidate.path)) continue;
    const commit = benchCommit(measure);
    if (commit === bench || listed.has(path) || !history.isAncestor(freeze, commit)) continue;
    throw new ScoreError(`Measure ${path} is at bench commit ${commit}, after the criteria freeze, and is not listed as abandoned`);
  }
}

function git(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function freezeHistory(root: string): FreezeHistory {
  return {
    isAncestor: (ancestor, descendant) => {
      const { status, stderr } = git(root, ["merge-base", "--is-ancestor", ancestor, descendant]);
      if (status === 0) return true;
      if (status === 1) return false;
      throw new ScoreError(`Git cannot tell whether ${ancestor} is an ancestor of ${descendant}: ${stderr.trim()}`);
    },
    changes: (from, to, paths) => {
      // Un commit par bloc : « @<hash> », puis ses fichiers. Sans détection
      // des déplacements : un fichier déplacé hors d'un chemin gelé y change.
      const { status, stdout, stderr } = git(root, ["log", "--no-renames", "--format=@%H", "--name-only", `${from}..${to}`, "--", ...paths]);
      if (status !== 0) throw new ScoreError(`git log ${from}..${to} failed: ${stderr.trim()}`);
      const found: { commit: string; files: string[] }[] = [];
      for (const line of stdout.split("\n")) {
        if (line.startsWith("@")) found.push({ commit: line.slice(1), files: [] });
        else if (line !== "") found.at(-1)?.files.push(line);
      }
      return found.reverse();
    },
  };
}
