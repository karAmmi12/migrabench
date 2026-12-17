// La relecture de la campagne AS-IS pendant les runs cadrés (spec 07,
// « Configurations et campagne » ; revue de conception de #310, point 2,
// validée par Karim le 16/12 en deux temps). Avant le fichier de la nouvelle
// campagne, une configuration cadrée versionnée et ses runs ne sont pas des
// orphelins si son identifiant est un identifiant cadré de
// score/hypothesis.json ; un run qu'aucune configuration ne liste reste
// refusé.
//
// Sur un clone local du dépôt à HEAD, avec toutes ses mesures et son
// historique : le test y versionne une configuration cadrée copiée de
// results/configurations/claude-code-without-framing.json (changent `id`,
// `framing`, `directory`, `campaign` retiré, `framingKit` ajouté) et un run.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadReportInputs } from "../../report/load.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import { AS_IS_REPORT } from "../verdict/expected.ts";

const base = mkdtempSync(join(tmpdir(), "mb-framing-as-is-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const git = (root: string, ...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" }).trim();
const write = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

let clones = 0;
function clone(): string {
  const root = join(base, `clone-${clones++}`);
  execFileSync("git", ["clone", "--quiet", ROOT, root]);
  return root;
}

const FRAMING_KIT = { skills: { "struts-inventory": cited(sha256("a")), "screen-migration": cited(sha256("b")) }, notice: cited(sha256("n")), providedStack: cited(sha256("p")) };

// Une configuration cadrée déclarée sans run, puis un run versionné et listé.
function framedConfiguration(root: string, id: string): void {
  const { campaign: _, ...plain } = JSON.parse(readFileSync(join(root, "results/configurations/claude-code-without-framing.json"), "utf8")) as Record<string, unknown>;
  const declared = { ...plain, id, framing: "with-framing", directory: `candidates/${id}`, framingKit: FRAMING_KIT, runs: [], substituted: [], interruptions: [] };
  write(root, `results/configurations/${id}.json`, `${JSON.stringify(declared, null, 2)}\n`);
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", `declare ${id}`);
  write(root, `candidates/${id}/run-01/candidate/README.md`, "run\n");
  write(root, `results/configurations/${id}.json`, `${JSON.stringify({ ...declared, runs: [`candidates/${id}/run-01`] }, null, 2)}\n`);
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", `run of ${id}`);
}

describe("the AS-IS campaign read again while framed runs are versioned", () => {
  it("is accepted with a framed configuration of the declaration and its run", { timeout: 120_000 }, () => {
    const root = clone();
    framedConfiguration(root, "claude-code-with-framing");
    expect(() => loadReportInputs(root, AS_IS_REPORT)).not.toThrow();
  });

  it("refuses a run that no configuration lists (witness)", { timeout: 120_000 }, () => {
    const root = clone();
    framedConfiguration(root, "claude-code-with-framing");
    write(root, "candidates/claude-code-with-framing/run-02/candidate/README.md", "stray\n");
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "stray run");
    expect(() => loadReportInputs(root, AS_IS_REPORT)).toThrow("Runs of candidates/ are in no configuration: candidates/claude-code-with-framing/run-02");
  });

  it("refuses the runs of a configuration that is not a framed one of the declaration (witness)", { timeout: 120_000 }, () => {
    const root = clone();
    framedConfiguration(root, "codex-cli-with-framing");
    expect(() => loadReportInputs(root, AS_IS_REPORT)).toThrow("Configuration codex-cli-with-framing is of no versioned campaign and is not a framed configuration of score/hypothesis.json");
  });
});
