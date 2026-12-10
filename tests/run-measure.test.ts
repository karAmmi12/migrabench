// Mesure du candidat d'un run dans le job des mesures (#293) : à la place du
// cas `reference-counted` sur main (`reference` ailleurs), sans verdict
// attendu. Le contrôle dit seulement que la mesure est terminée (pas
// invalide), bien formée, et comptée quand elle doit l'être.
import { describe, expect, it } from "vitest";
import { MEASURE_CASES, measuredCase, runProblems } from "../scripts/measure-cases.ts";
import { MEASURES, readJsonFixture, readMeasure, variant } from "./real-fixtures.ts";

const RUN = { kind: "run", candidate: "candidates/claude-code-without-framing/run-01/candidate", configuration: "claude-code-without-framing", run: "run-01" } as const;

// Première mesure comptée du candidat de référence (exécution 45624689673,
// commit 52303ae) : la forme qu'aurait la mesure comptée d'un run.
const counted = readMeasure(MEASURES.reference);
const countedOracle = readJsonFixture<object>(`${MEASURES.reference.results}/oracle.json`);
const REFERENCE = "fixtures/reference-candidate";
// Mesure de diagnostic d'un candidat qui échoue au contrat (même exécution).
const contractFailure = readMeasure(MEASURES.contractInvalid);
const CONTRACT_INVALID = "fixtures/defective-candidates/contract-invalid";
// Première mesure du candidat d'un run (exécution 48571306916, commit
// 463029f, de diagnostic : tests/fixtures/ci48571306916/PROVENANCE.md).
const RUN_MEASURE = "ci48571306916/results/diagnostic/20261210T144523Z-463029f-claude-code-without-framing-run-01-candidate-ci48571306916.1-1";
const runRecord = readJsonFixture<Record<string, unknown>>(`${RUN_MEASURE}/measure.json`);
const runOracle = readJsonFixture<object>(`${RUN_MEASURE}/oracle.json`);

describe("measuredCase", () => {
  it("keeps exactly the current case when the input is empty", () => {
    expect(measuredCase("reference-counted", { kind: "reference" })).toEqual({ name: "reference-counted", expected: MEASURE_CASES["reference-counted"] });
    // Le même objet, pas une copie : le cas actuel, sans rien de changé.
    const counted = measuredCase("reference-counted", { kind: "reference" });
    const diagnostic = measuredCase("reference", { kind: "reference" });
    expect("expected" in counted && counted.expected).toBe(MEASURE_CASES["reference-counted"]);
    expect("expected" in diagnostic && diagnostic.expected).toBe(MEASURE_CASES.reference);
  });

  it("measures the run in counted mode in place of the counted reference", () => {
    expect(measuredCase("reference-counted", RUN)).toEqual({ name: "run-counted", candidate: RUN.candidate, counted: true });
  });

  it("measures the run for diagnosis in place of the diagnostic reference", () => {
    expect(measuredCase("reference", RUN)).toEqual({ name: "run", candidate: RUN.candidate, counted: false });
  });

  it("refuses a run in place of any other case", () => {
    expect(() => measuredCase("contract-invalid", RUN)).toThrow(/reference/);
  });
});

describe("runProblems", () => {
  it("has nothing to report for the first measure of a run", () => {
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record: runRecord, oracle: runOracle })).toEqual([]);
  });

  // Revue de Gemini de #296, point 6.
  it("reports a missing oracle.json when the oracle ran", () => {
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record: runRecord, oracle: undefined })).toEqual(["oracle.json is missing, where oracle.executed is true"]);
  });

  it("accepts only the categories of a valid measure", () => {
    for (const category of ["completed-ish", "", "interrupted"]) {
      const record = variant(runRecord, (copy) => Object.assign(copy, { verdict: { category, reason: "ok" } }));
      expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record, oracle: runOracle })).toEqual([`verdict is ${category} (ok): not a category of a valid measure`]);
    }
  });

  it("reports a measure of another candidate than the one asked for", () => {
    expect(runProblems({ counted: false, candidate: "candidates/claude-code-without-framing/run-02/candidate" }, { exitCode: 0, record: runRecord, oracle: runOracle })).toEqual([
      "candidate.path is candidates/claude-code-without-framing/run-01/candidate, expected candidates/claude-code-without-framing/run-02/candidate",
    ]);
  });

  it("has nothing to report for a completed counted measure", () => {
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record: counted, oracle: countedOracle })).toEqual([]);
  });

  // Une catégorie d'échec du candidat est un résultat, pas une panne : aucun verdict n'est attendu.
  it("accepts any category but invalid", () => {
    expect(runProblems({ counted: false, candidate: CONTRACT_INVALID }, { exitCode: 0, record: contractFailure, oracle: undefined })).toEqual([]);
    for (const [category, reason] of [["candidate-failure", "build-failed"], ["stack-down-while-candidate", "stack-down-while-candidate"]]) {
      const record = variant(counted, (copy) => Object.assign(copy, { verdict: { category, reason } }));
      expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record, oracle: countedOracle })).toEqual([]);
    }
  });

  it("reports an invalid measure: a failure of the bench, not a result", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { verdict: { category: "invalid", reason: "docker-unresponsive", evidence: "docker ps" } }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 3, record, oracle: countedOracle })).toEqual(["exit code is 3, expected 0", "verdict is invalid (docker-unresponsive): the bench failed, the measure is not a result"]);
  });

  it("reports a measure with no verdict or a missing phase", () => {
    const noVerdict = variant(counted, (copy) => Object.assign(copy, { verdict: undefined }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record: noVerdict, oracle: countedOracle })).toEqual(["verdict is missing"]);
    const missingPhase = variant(counted, (copy) => Object.assign(copy, { phases: (copy.phases as { name: string }[]).filter(({ name }) => name !== "closing") }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record: missingPhase, oracle: countedOracle })).toEqual(["phase closing is missing"]);
  });

  it("reports a measure that should count but does not", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { counted: false, environment: { ...(copy.environment as object), worktree: "dirty" }, originMain: undefined }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record, oracle: countedOracle })).toEqual(["counted is false, expected true", "environment.worktree is dirty, expected clean", "originMain is missing"]);
  });

  // Relecture de Gemini de 3bd0b69, à corriger 4.
  it("refuses a completed measure whose oracle did not run or left no oracle.json", () => {
    const notExecuted = variant(runRecord, (copy) => Object.assign(copy, { oracle: { ...(copy.oracle as object), executed: false } }));
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record: notExecuted, oracle: runOracle })).toEqual(["verdict is completed, where oracle.executed is false"]);
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record: notExecuted, oracle: undefined })).toEqual([
      "verdict is completed, where oracle.executed is false",
      "oracle.json is missing, where the verdict is completed",
    ]);
    const noOracle = variant(runRecord, (copy) => Object.assign(copy, { oracle: undefined }));
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record: noOracle, oracle: runOracle })).toEqual(["verdict is completed, where oracle.executed is undefined"]);
  });

  it("refuses an empty reason", () => {
    const record = variant(runRecord, (copy) => Object.assign(copy, { verdict: { ...(copy.verdict as object), reason: "" } }));
    expect(runProblems({ counted: false, candidate: RUN.candidate }, { exitCode: 0, record, oracle: runOracle })).toEqual(["verdict.reason is empty"]);
  });

  it("refuses a counted measure that cites no CI run", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { environment: { ...(copy.environment as object), ciRun: undefined } }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record, oracle: countedOracle })).toEqual(["environment.ciRun is missing: a counted measure comes from a CI run"]);
  });

  it("reports an imposed salt", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { saltImposed: true }));
    expect(runProblems({ counted: true, candidate: REFERENCE }, { exitCode: 0, record, oracle: countedOracle })).toEqual(["measure.json: saltImposed is true, expected false"]);
  });
});
