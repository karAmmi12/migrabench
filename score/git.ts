// Accès à Git des lecteurs du score (score/*-git.ts) : le seul endroit du
// score qui lance `git`. Les modules de score/ restent purs ; leurs lecteurs
// Git leur donnent les faits.
import { spawnSync } from "node:child_process";
import { ScoreError } from "./input.ts";

// Un journal d'agent dépasse la limite par défaut d'un tampon (1 Mio).
const MAX_BUFFER = 512 * 1024 * 1024;

export function git(root: string, args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: MAX_BUFFER });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function gitOut(root: string, args: readonly string[]): string {
  const result = git(root, args);
  if (result.status !== 0) throw new ScoreError(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

// `ancestor` est-il un ancêtre de `descendant`, ou ce commit lui-même ? Lu
// dans l'ascendance (`merge-base --is-ancestor`), jamais dans les dates.
export function isAncestor(root: string, ancestor: string, descendant: string): boolean {
  const { status, stderr } = git(root, ["merge-base", "--is-ancestor", ancestor, descendant]);
  if (status === 0) return true;
  if (status === 1) return false;
  throw new ScoreError(`Git cannot tell whether ${descendant} descends from ${ancestor}: ${stderr.trim()}`);
}
