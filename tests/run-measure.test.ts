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
// Mesure de diagnostic d'un candidat qui échoue au contrat (même exécution).
const contractFailure = readMeasure(MEASURES.contractInvalid);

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
  it("has nothing to report for a completed counted measure", () => {
    expect(runProblems({ counted: true }, { exitCode: 0, record: counted, oracle: countedOracle })).toEqual([]);
  });

  // Une catégorie d'échec du candidat est un résultat, pas une panne : aucun verdict n'est attendu.
  it("accepts any category but invalid", () => {
    expect(runProblems({ counted: false }, { exitCode: 0, record: contractFailure, oracle: undefined })).toEqual([]);
    for (const [category, reason] of [["candidate-failure", "build-failed"], ["stack-down-while-candidate", "stack-down-while-candidate"]]) {
      const record = variant(counted, (copy) => Object.assign(copy, { verdict: { category, reason } }));
      expect(runProblems({ counted: true }, { exitCode: 0, record, oracle: countedOracle })).toEqual([]);
    }
  });

  it("reports an invalid measure: a failure of the bench, not a result", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { verdict: { category: "invalid", reason: "docker-unresponsive", evidence: "docker ps" } }));
    expect(runProblems({ counted: true }, { exitCode: 3, record, oracle: countedOracle })).toEqual(["exit code is 3, expected 0", "verdict is invalid (docker-unresponsive): the bench failed, the measure is not a result"]);
  });

  it("reports a measure with no verdict or a missing phase", () => {
    const noVerdict = variant(counted, (copy) => Object.assign(copy, { verdict: undefined }));
    expect(runProblems({ counted: true }, { exitCode: 0, record: noVerdict, oracle: countedOracle })).toEqual(["verdict is missing"]);
    const missingPhase = variant(counted, (copy) => Object.assign(copy, { phases: (copy.phases as { name: string }[]).filter(({ name }) => name !== "closing") }));
    expect(runProblems({ counted: true }, { exitCode: 0, record: missingPhase, oracle: countedOracle })).toEqual(["phase closing is missing"]);
  });

  it("reports a measure that should count but does not", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { counted: false, environment: { ...(copy.environment as object), worktree: "dirty" }, originMain: undefined }));
    expect(runProblems({ counted: true }, { exitCode: 0, record, oracle: countedOracle })).toEqual(["counted is false, expected true", "environment.worktree is dirty, expected clean", "originMain is missing"]);
  });

  it("reports an imposed salt", () => {
    const record = variant(counted, (copy) => Object.assign(copy, { saltImposed: true }));
    expect(runProblems({ counted: true }, { exitCode: 0, record, oracle: countedOracle })).toEqual(["measure.json: saltImposed is true, expected false"]);
  });
});
