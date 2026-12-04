// Chaque résultat d'étalonnage versionné dans results/calibration/ passe le
// contrôle de oracle/result-check.ts (#53 étendu par #72) : arbre propre, Node
// de .nvmrc, commit du banc connu, aucun chemin machine. Seul un étalonnage
// fait en CI y est versionné : il cite aussi son exécution de CI.
//
// Entrées déclarées (#113, cas 9) : elles se recalculent depuis Git à son
// commit du banc, qui est dans l'historique de HEAD. Un résultat édité à la
// main porterait sinon les entrées du jour. Un étalonnage fait sur une PR puis
// fusionné en squash cite un commit hors de l'historique : il ne se versionne
// pas, même si la tête de la PR reste récupérable.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FETCH_PULL_HEADS, repositoryEnvironment } from "../../oracle/repository.ts";
import { checkCalibrationResult, formatViolation } from "../../oracle/result-check.ts";
import { type CalibrationInputs, calibrationInputsAt } from "../../runner/calibration-inputs.ts";
import { calibrationDefects } from "../../runner/calibration-assembly.ts";
import { CALIBRATION_DIR_FROM_ROOT } from "../../runner/paths.ts";

const ROOT = new URL("../../", import.meta.url);
const environment = repositoryEnvironment(ROOT);
const files = readdirSync(new URL(CALIBRATION_DIR_FROM_ROOT, ROOT))
  .filter((name) => name.endsWith(".json"))
  .sort();

interface Declaring {
  environment: { benchCommit: string; calibrationInputs?: CalibrationInputs };
}

// Ce qui dément les entrées déclarées par un résultat, ou `undefined`.
async function inputsProblem(root: string, { environment: { benchCommit, calibrationInputs: declared } }: Declaring): Promise<string | undefined> {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", benchCommit, "HEAD"], { cwd: root, stdio: "pipe" });
  } catch {
    return `bench commit ${benchCommit} is not in the history of HEAD`;
  }
  const actual = await calibrationInputsAt(root, benchCommit, declared!.paths);
  return JSON.stringify(actual) === JSON.stringify(declared) ? undefined : `declared ${declared!.digest}, commit ${benchCommit} gives ${actual.digest}`;
}

describe("versioned calibration results", () => {
  it("there are versioned calibrations to check", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  // Revue de #89 : les formats 1 et 2, d'une seule machine, sont ceux des
  // résultats versionnés avant #89. Aucun autre ne s'ajoute : rétrograder le
  // format ôterait le contrôle de complétude.
  it("holds no new result of a format before 3", () => {
    const earlier = files.filter((name) => (JSON.parse(readFileSync(new URL(`${CALIBRATION_DIR_FROM_ROOT}/${name}`, ROOT), "utf8")) as { format: number }).format < 3);

    expect(earlier).toEqual([
      "20261123T215140Z-344b70c-ci45273672040.1-1.json",
      "20261123T225559Z-6a135fe-ci45284030833.1-1.json",
      "20261124T232316Z-aeb3037-ci45509307133.1-1.json",
      "20261202T032221Z-5e25353-ci46801879667.1-1.json",
    ]);
  });

  it.each(files)("%s passes the calibration result check and cites its CI run", (name) => {
    const file = `${CALIBRATION_DIR_FROM_ROOT}/${name}`;
    const result = JSON.parse(readFileSync(new URL(file, ROOT), "utf8")) as { environment?: { ciRun?: unknown } };
    const violations = checkCalibrationResult(result, environment);
    const hint = violations.some(({ rule }) => rule === "benchCommit")
      ? `\nThe bench commit may only be reachable from its pull request head: ${FETCH_PULL_HEADS}`
      : "";
    const messages = violations.map((violation) => formatViolation(file, violation));
    expect(messages, `${messages.join("\n")}${hint}`).toEqual([]);
    expect(result.environment?.ciRun, `${file}: not a CI calibration`).toBeDefined();
    // #89, cas 5 : un résultat de format 3 est complet, et ses limites se
    // recalculent depuis ses relevés (calibration-assembly.test.ts en est le
    // témoin).
    expect(calibrationDefects(result), file).toEqual([]);
  });
});

describe("the inputs that a versioned calibration declares", () => {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`${CALIBRATION_DIR_FROM_ROOT}/${name}`, ROOT), "utf8")) as Declaring;

  it("are those of its bench commit, when it declares any", async () => {
    for (const name of files.filter((file) => read(file).environment.calibrationInputs !== undefined)) {
      expect(await inputsProblem(fileURLToPath(ROOT), read(name)), name).toBeUndefined();
    }
  });

  // Témoin : tant qu'aucun résultat versionné ne déclare d'entrées, le
  // contrôle ci-dessus n'examine rien.
  it("would be refused with other digests, or from a commit outside the history", async () => {
    const root = mkdtempSync(join(tmpdir(), "mb-declared-"));
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env, stdio: "pipe" }).trim();
    const commit = (content: string) => {
      writeFileSync(join(root, ".nvmrc"), content);
      git("add", "-A");
      git("commit", "-q", "-m", content);
      return git("rev-parse", "HEAD");
    };
    git("init", "-q", "--initial-branch=main");
    const base = commit("base");
    git("switch", "-q", "-c", "pull-request");
    const squashedAway = commit("calibrated");
    git("switch", "-q", "main");
    const declaredAt = async (benchCommit: string) => ({ environment: { benchCommit, calibrationInputs: await calibrationInputsAt(root, benchCommit, [".nvmrc"]) } });

    expect(await inputsProblem(root, await declaredAt(base))).toBeUndefined();
    expect(await inputsProblem(root, await declaredAt(squashedAway))).toContain("not in the history of HEAD");
    const edited = await declaredAt(base);
    edited.environment.calibrationInputs.files[".nvmrc"] = "sha256:0000";
    expect(await inputsProblem(root, edited)).toContain(`commit ${base} gives`);
  });
});
