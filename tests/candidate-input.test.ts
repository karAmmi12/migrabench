// Entrée `candidate` du workflow « Mesures » (#293) : vide, la référence ;
// sinon, le candidat d'un run versionné, `candidates/<configuration>/run-NN/candidate`,
// et rien d'autre.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkCandidateInput } from "../scripts/candidate-input.ts";
import { ROOT } from "../shared/root.ts";

const CONFIGURATION = "claude-code-without-framing";

// Un dépôt jetable : une configuration et ses runs, chaque run avec son dossier candidate/.
function tree({ runs = ["run-01", "run-02"], present = runs }: { runs?: string[]; present?: string[] } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "candidate-input-"));
  mkdirSync(join(root, "results/configurations"), { recursive: true });
  writeFileSync(
    join(root, "results/configurations", `${CONFIGURATION}.json`),
    JSON.stringify({ format: "configuration/2", id: CONFIGURATION, directory: `candidates/${CONFIGURATION}`, runs: runs.map((run) => `candidates/${CONFIGURATION}/${run}`) }),
  );
  for (const run of present) mkdirSync(join(root, "candidates", CONFIGURATION, run, "candidate"), { recursive: true });
  return root;
}

const refused = (value: string, root = tree()) => {
  const result = checkCandidateInput(value, root);
  expect(result.ok, `${JSON.stringify(value)} accepted`).toBe(false);
  return result.ok ? "" : result.reason;
};

describe("checkCandidateInput", () => {
  it("takes an empty value for the reference", () => {
    expect(checkCandidateInput("", tree())).toEqual({ ok: true, input: { kind: "reference" } });
  });

  it("accepts the candidate of a run listed in its configuration", () => {
    expect(checkCandidateInput(`candidates/${CONFIGURATION}/run-02/candidate`, tree())).toEqual({
      ok: true,
      input: { kind: "run", candidate: `candidates/${CONFIGURATION}/run-02/candidate`, configuration: CONFIGURATION, run: "run-02" },
    });
  });

  // Les dix runs de la phase C, dans le vrai dépôt.
  it.each(["claude-code-without-framing", "antigravity-cli-without-framing"])("accepts every run of %s in this repository", (configuration) => {
    for (const run of ["run-01", "run-02", "run-03", "run-04", "run-05"]) {
      expect(checkCandidateInput(`candidates/${configuration}/${run}/candidate`, ROOT).ok).toBe(true);
    }
  });

  it("refuses a path outside candidates/", () => {
    expect(refused("fixtures/reference-candidate")).toMatch(/candidates\/<configuration>\/run-NN\/candidate/);
    expect(refused(`results/${CONFIGURATION}/run-01/candidate`)).toMatch(/candidates\/<configuration>/);
  });

  it("refuses a path with ..", () => {
    refused(`candidates/${CONFIGURATION}/../${CONFIGURATION}/run-01/candidate`);
    refused(`candidates/${CONFIGURATION}/run-01/candidate/..`);
    refused(`candidates/../fixtures/run-01/candidate`);
  });

  it("refuses an absolute path", () => {
    const root = tree();
    refused(join(root, `candidates/${CONFIGURATION}/run-01/candidate`), root);
    refused(`/candidates/${CONFIGURATION}/run-01/candidate`, root);
  });

  it("refuses any other spelling of a valid path", () => {
    for (const value of [
      ` candidates/${CONFIGURATION}/run-01/candidate`,
      `candidates/${CONFIGURATION}/run-01/candidate/`,
      `./candidates/${CONFIGURATION}/run-01/candidate`,
      `candidates//${CONFIGURATION}/run-01/candidate`,
      `candidates/${CONFIGURATION}/run-1/candidate`,
      `candidates/${CONFIGURATION}/run-01`,
      " ",
    ]) refused(value);
  });

  it("refuses a configuration with no versioned configuration file", () => {
    const root = tree();
    mkdirSync(join(root, "candidates/unknown-tool/run-01/candidate"), { recursive: true });
    expect(refused("candidates/unknown-tool/run-01/candidate", root)).toMatch(/results\/configurations\/unknown-tool\.json/);
  });

  it("refuses a run missing from the runs of its configuration", () => {
    const root = tree({ runs: ["run-01"], present: ["run-01", "run-02"] });
    expect(refused(`candidates/${CONFIGURATION}/run-02/candidate`, root)).toMatch(/runs/);
  });

  it("refuses a listed run whose directory is not in the tree", () => {
    const root = tree({ runs: ["run-01", "run-02"], present: ["run-01"] });
    expect(refused(`candidates/${CONFIGURATION}/run-02/candidate`, root)).toMatch(/no directory/);
  });

  it("refuses a symbolic link anywhere on the path", () => {
    const linkedCandidate = tree({ runs: ["run-01", "run-02"], present: ["run-01"] });
    mkdirSync(join(linkedCandidate, "candidates", CONFIGURATION, "run-02"));
    symlinkSync(join(linkedCandidate, "candidates", CONFIGURATION, "run-01", "candidate"), join(linkedCandidate, "candidates", CONFIGURATION, "run-02", "candidate"));
    expect(refused(`candidates/${CONFIGURATION}/run-02/candidate`, linkedCandidate)).toMatch(/symbolic link/);

    const linkedRun = tree({ runs: ["run-01", "run-02"], present: ["run-01"] });
    symlinkSync(join(linkedRun, "candidates", CONFIGURATION, "run-01"), join(linkedRun, "candidates", CONFIGURATION, "run-02"));
    expect(refused(`candidates/${CONFIGURATION}/run-02/candidate`, linkedRun)).toMatch(/symbolic link/);
  });

  it("refuses a value with shell metacharacters, before touching the tree", () => {
    for (const value of [
      `candidates/${CONFIGURATION}/run-01/candidate; touch pwned`,
      `candidates/${CONFIGURATION}/run-01/candidate$(touch pwned)`,
      `candidates/${CONFIGURATION}/run-01/candidate\`id\``,
      `candidates/${CONFIGURATION}/run-01/candidate | id`,
      `candidates/${CONFIGURATION}/run-01/candidate && id`,
      `candidates/${CONFIGURATION}/run-01/candidate\nid`,
      `candidates/$HOME/run-01/candidate`,
      `candidates/*/run-01/candidate`,
      `candidates/${CONFIGURATION}/run-0?/candidate`,
      `candidates/${CONFIGURATION}/run-01/'candidate'`,
      `candidates/${CONFIGURATION}/run-01/"candidate"`,
    ]) expect(refused(value)).toMatch(/candidates\/<configuration>\/run-NN\/candidate/);
  });
});
