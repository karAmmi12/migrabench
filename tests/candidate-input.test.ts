// Entrée `candidate` du workflow « Mesures » (#293) : vide, la référence ;
// sinon, le candidat d'un run versionné, `candidates/<configuration>/run-NN/candidate`,
// ou celui du témoin de compte (#316), et rien d'autre.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { candidateInputFromEnv, checkCandidateInput } from "../scripts/candidate-input.ts";
import { cited, sha256 } from "../shared/digest.ts";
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

// Le témoin de compte (#316, revue de conception, cas 1 et 2) : une copie du
// vrai run fixtures/control-runs/claude-code-account-witness/20261230T121426Z
// (commit 47fa50f1). Chaque test ne change que le champ qu'il nomme.
const WITNESS = "fixtures/control-runs/claude-code-account-witness";
const LAUNCH = "20261230T121426Z";
const WITNESS_CANDIDATE = `${WITNESS}/${LAUNCH}/candidate`;
type Json = Record<string, any>;

function witnessTree(): string {
  const root = mkdtempSync(join(tmpdir(), "candidate-input-witness-"));
  cpSync(join(ROOT, WITNESS, LAUNCH), join(root, WITNESS, LAUNCH), { recursive: true });
  return root;
}
function edit(root: string, file: string, change: (record: Json) => void, launch = LAUNCH): void {
  const path = join(root, WITNESS, launch, "provenance", file);
  const record = JSON.parse(readFileSync(path, "utf8")) as Json;
  change(record);
  writeFileSync(path, JSON.stringify(record));
}

describe("the run of the account witness", () => {
  it("is accepted in this repository", () => {
    expect(checkCandidateInput(WITNESS_CANDIDATE, ROOT)).toEqual({ ok: true, input: { kind: "run", candidate: WITNESS_CANDIDATE, configuration: "claude-code-account-witness", run: LAUNCH } });
  });

  it("is the only control run accepted", () => {
    for (const value of [
      "fixtures/control-runs/claude-code-framed/20261229T141916Z/candidate",
      "fixtures/control-runs/antigravity-cli-framed/20261229T144257Z/candidate",
      `${WITNESS}/${LAUNCH}`,
      `${WITNESS}/${LAUNCH}/candidate/`,
      `${WITNESS}/interruptions/${LAUNCH}/candidate`,
      `${WITNESS}/../claude-code-framed/20261229T141916Z/candidate`,
      `${WITNESS}/run-01/candidate`,
      `${WITNESS_CANDIDATE}; id`,
      `${WITNESS_CANDIDATE}\n`,
    ]) expect(refused(value, ROOT)).toMatch(/must be empty/);
  });

  it("is refused without its record, or with a record that is not of a finished control run of the witness", () => {
    const missing = witnessTree();
    rmSync(join(missing, WITNESS, LAUNCH, "provenance/agent-run.json"));
    expect(refused(WITNESS_CANDIDATE, missing)).toMatch(/agent-run\.json/);
    const changes: [string, (record: Json) => void][] = [
      ["mode", (record) => (record["mode"] = "counted")],
      ["configuration", (record) => (record["configuration"] = "claude-code-framed")],
      ["run", (record) => (record["run"] = "20261230T000000Z")],
      ["outcome", (record) => (record["outcome"] = { kind: "interrupted" })],
    ];
    for (const [field, change] of changes) {
      const root = witnessTree();
      edit(root, "agent-run.json", change);
      expect(refused(WITNESS_CANDIDATE, root)).toContain(`its record gives ${field}`);
    }
  });

  it("is refused without the conforming reading of its conditions, at the digest its record cites", () => {
    const uncited = witnessTree();
    edit(uncited, "agent-run.json", (record) => delete record["conditions"]);
    expect(refused(WITNESS_CANDIDATE, uncited)).toMatch(/conditions/);
    const rewritten = witnessTree();
    edit(rewritten, "conditions.json", (record) => (record["checkedAt"] = "2026-12-30T00:00:00.000Z"));
    expect(refused(WITNESS_CANDIDATE, rewritten)).toMatch(/digest/);
    for (const change of [(record: Json) => (record["outcome"] = "unverified"), (record: Json) => (record["configuration"] = "claude-code-framed"), (record: Json) => (record["launch"] = "20261230T000000Z")]) {
      const root = witnessTree();
      edit(root, "conditions.json", change);
      const digest = cited(sha256(readFileSync(join(root, WITNESS, LAUNCH, "provenance/conditions.json"), "utf8")));
      edit(root, "agent-run.json", (record) => (record["conditions"].digest = digest));
      expect(refused(WITNESS_CANDIDATE, root)).toMatch(/conforming/);
    }
  });

  it("is refused beside another finished run of the witness, and accepted beside an interruption", () => {
    const root = witnessTree();
    mkdirSync(join(root, WITNESS, "interruptions/20261230T110000Z"), { recursive: true });
    expect(checkCandidateInput(WITNESS_CANDIDATE, root).ok).toBe(true);
    mkdirSync(join(root, WITNESS, "20261230T110000Z"));
    expect(refused(WITNESS_CANDIDATE, root)).toMatch(/20261230T110000Z/);
  });

  it("is refused through a symbolic link", () => {
    const root = witnessTree();
    renameSync(join(root, WITNESS, LAUNCH, "candidate"), join(root, "elsewhere"));
    symlinkSync(join(root, "elsewhere"), join(root, WITNESS_CANDIDATE));
    expect(refused(WITNESS_CANDIDATE, root)).toMatch(/symbolic link/);
  });

  // Sur main, le workflow compte la mesure (`reference-counted`) ; hors de
  // GitHub, la référence manque et rien ne dit que la mesure n'est pas comptée.
  it("is measured from a branch other than main only", () => {
    const from = (ref?: string) => candidateInputFromEnv(ROOT, { MB_CANDIDATE: WITNESS_CANDIDATE, ...(ref === undefined ? {} : { GITHUB_REF: ref }) });
    expect(from("refs/heads/measure/316-account-witness").ok).toBe(true);
    for (const ref of ["refs/heads/main", "refs/tags/v1", "", undefined]) {
      const result = from(ref);
      expect(result.ok ? "" : result.reason).toMatch(/never counted/);
    }
  });

  it("leaves the reference and the counted runs measured on main", () => {
    expect(candidateInputFromEnv(ROOT, { GITHUB_REF: "refs/heads/main" }).ok).toBe(true);
    expect(candidateInputFromEnv(ROOT, { MB_CANDIDATE: `candidates/${CONFIGURATION}/run-01/candidate`, GITHUB_REF: "refs/heads/main" }).ok).toBe(true);
  });
});
