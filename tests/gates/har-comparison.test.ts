// Comparaison HAR (spec de l'étape 4, « Comparaison HAR (relevée) »). Le
// résultat de l'oracle et les HAR sont de vraies sorties : le candidat de
// référence (tests/fixtures/ci45861318349/), le candidat d'essai
// (tests/fixtures/local-9d1b088/) et la sonde de #133. Un test qui en change un
// ne change que le champ regardé.
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GateContext } from "../../gates/context.ts";
import { checkSameScenarios, type ComparedScenario, compareScenario, DATASET_FILE, EXPECTED_PAYLOADS_FILE, extendedDataset, harComparisonGate, oracleScenarios, parseExpectedPayloads, STATUS_FILE, summarizeComparison } from "../../gates/har-comparison.ts";
import { runGates } from "../../gates/registry.ts";
import type { Sent, SentHar } from "../../gates/sent-values.ts";
import { archiveReference } from "../../oracle/archive-reference.ts";
import { expectedScenario, inputDigests } from "../../scripts/expected-payloads.ts";
import { ROOT, readBenchEnv } from "../../shared/root.ts";
import { absoluteFixturePath, readJsonFixture } from "../real-fixtures.ts";

const REFERENCE_RUN = "ci45861318349/results/diagnostic/20261126T164430Z-0d2eb7a-reference-candidate/oracle.json";
const REFERENCE_HARS = "ci45861318349/oracle-artifacts/20261126T164430Z-0d2eb7a-reference-candidate/oracle";
const report = () => readJsonFixture<JSONReport>(REFERENCE_RUN);
const repo = (file: string) => readFileSync(join(ROOT, file), "utf8");
const dataset = extendedDataset(repo(DATASET_FILE), repo(STATUS_FILE), "2025-11-15");
const payloads = parseExpectedPayloads(repo(EXPECTED_PAYLOADS_FILE));

const sent = (values: Partial<Sent> = {}): Sent => ({ requests: 1, reads: [], writes: [], readSegments: [], writeSegments: [], unread: [], foreign: new Map(), ...values });
const rules = { dataset: dataset.values, archiveReferences: new Set<string>(), inputBlocked: false };

describe("expected-payloads.json", () => {
  it("has the inputs it was extracted from: extract it again if this fails", () => {
    expect(payloads.inputs).toEqual(inputDigests());
  });

  it("never holds the archive token, the archive reference nor a request to the archive service", async () => {
    const { ARCHIVE_TOKEN } = await readBenchEnv();
    expect(ARCHIVE_TOKEN).toBeTruthy();
    expect(repo(EXPECTED_PAYLOADS_FILE)).not.toContain(ARCHIVE_TOKEN);
  });

  it("has the 38 scenarios of the oracle, from the legacy on a clean worktree", () => {
    expect(Object.keys(payloads.scenarios).toSorted()).toEqual(oracleScenarios(report()).map(({ title }) => title).toSorted());
    expect(payloads.provenance.baseUrl).toBe("http://localhost:8080");
  });

  it("keeps the dates raw and no empty value", () => {
    expect(payloads.scenarios["search-filed-to-format"]?.reads).toEqual(["31/02/2025"]);
    expect(payloads.scenarios["search-number-spaces"]?.reads).toEqual(["D-0001 "]);
    expect(payloads.scenarios["sheet-subject-required"]?.writes).toEqual(["D-0107", "Pierre-Étienne Duval"]);
  });
});

describe("expectedScenario", () => {
  it("reads the legacy origin only: the archive token of the receipt link stays out", async () => {
    // Le HAR du candidat de référence porte la requête au service d'archivage.
    const har = readJsonFixture<SentHar>(`${REFERENCE_HARS}/remise-receipt-agent-chromium/scenario.har`);
    expect(JSON.stringify(har)).toContain((await readBenchEnv()).ARCHIVE_TOKEN);
    expect(expectedScenario(har, "http://127.0.0.1:8100")).toEqual({ reads: ["D-0007"], writes: [] });
    expect(expectedScenario(har, "http://localhost:8080")).toEqual({ reads: [], writes: [] });
  });
});

describe("parseExpectedPayloads and checkSameScenarios", () => {
  it.each(["", "{", "{}", '{"scenarios":{}}', '{"scenarios":{"a":{"reads":[1],"writes":[]}}}', '{"scenarios":{"a":null}}'])("refuses %j", (json) => {
    expect(() => parseExpectedPayloads(json)).toThrow();
  });
  it("refuses a scenario that only one side has", () => {
    expect(() => checkSameScenarios(["a", "b"], ["a"])).toThrow("b");
    expect(() => checkSameScenarios(["a"], ["a", "c"])).toThrow("c");
    expect(() => checkSameScenarios(["b", "a"], ["a", "b"])).not.toThrow();
  });
});

describe("extendedDataset", () => {
  it.each(["D-0102", "Élodie Marchand", "2024-05-06", "BROUILLON", "Brouillon", "En instruction", "2025-11-15"])("has %j", (value) => {
    expect(dataset.values.has(value)).toBe(true);
  });
});

describe("oracleScenarios", () => {
  it("joins a scenario to its HAR by the attachment, not by the folder name", () => {
    const renamed = JSON.parse(JSON.stringify(report()).replaceAll("remise-remise-summary-chromium/scenario.har", "elsewhere/x.har")) as JSONReport;
    expect(oracleScenarios(renamed).find(({ title }) => title === "remise-summary")).toMatchObject({ har: "elsewhere/x.har", passed: true, inputBlocked: false });
  });
  it("refuses a scenario without a har attachment", () => {
    const without = JSON.parse(JSON.stringify(report()).replaceAll('"name":"har"', '"name":"other"')) as JSONReport;
    expect(() => oracleScenarios(without)).toThrow("has no har attachment");
  });
  it("sees the input-blocked variant", () => {
    const blocked = JSON.parse(JSON.stringify(report()).replaceAll("maxlength=message", "maxlength=input-blocked")) as JSONReport;
    expect(oracleScenarios(blocked).filter(({ inputBlocked }) => inputBlocked).map(({ title }) => title)).toEqual(["sheet-applicant-maxlength", "sheet-subject-maxlength"]);
  });
});

describe("compareScenario", () => {
  const expected = { reads: ["D-0102", "27/10/2025"], writes: ["D-0102", "Thérèse Lagarde"] };

  it("finds no gap whatever the order, the duplicates and the date format", () => {
    expect(compareScenario(expected, sent({ reads: ["2025-10-27", "D-0102", "D-0102", "", "1"], writes: ["Thérèse Lagarde", "D-0102"] }), rules)).toEqual({
      all: { missing: [], extra: [], extraDataset: [] },
      writes: { missing: [], extra: [], extraDataset: [] },
    });
  });

  it("counts the whole dossier sent back as extra, from the dataset, on the writes", () => {
    const { all, writes } = compareScenario(expected, sent({ reads: expected.reads, writes: [...expected.writes, "Brouillon", "08/09/2025", "csrf-1"] }), rules);
    expect(all).toEqual({ missing: [], extra: ["Brouillon", "2025-09-08", "csrf-1"], extraDataset: ["Brouillon", "2025-09-08"] });
    expect(writes).toEqual({ missing: [], extra: ["Brouillon", "2025-09-08", "csrf-1"], extraDataset: ["Brouillon", "2025-09-08"] });
  });

  it("sees on the writes a value missing there but sent by the search", () => {
    const { all, writes } = compareScenario(expected, sent({ reads: expected.reads, writes: ["Thérèse Lagarde"] }), rules);
    expect([all.missing, writes.missing]).toEqual([[], ["D-0102"]]);
  });

  it("takes a path segment for a missing value and for the dataset, never for an extra", () => {
    const { all, writes } = compareScenario(expected, sent({ reads: expected.reads, writes: ["Thérèse Lagarde"], writeSegments: ["api", "dossiers", "D-0102", "REMIS"] }), rules);
    expect(all).toEqual({ missing: [], extra: [], extraDataset: ["REMIS"] });
    expect(writes).toEqual({ missing: [], extra: [], extraDataset: ["REMIS"] });
  });

  it("ignores the archive reference by its value, whatever its case, and not another hexadecimal text", () => {
    const reference = archiveReference("salt", "D-0007");
    const values = sent({ reads: [...expected.reads, reference.toLowerCase(), "ABCDEF012345"], writes: expected.writes });
    expect(compareScenario(expected, values, { ...rules, archiveReferences: new Set([reference]) }).all.extra).toEqual(["ABCDEF012345"]);
  });

  it("does not expect the values of a form the oracle did not submit, and does not call them extra", () => {
    const blocked = { ...rules, inputBlocked: true };
    const none = compareScenario(expected, sent({ reads: expected.reads }), blocked);
    expect([none.all.missing, none.writes.missing]).toEqual([[], []]);
    expect(compareScenario(expected, sent(expected), blocked).all.extra).toEqual([]);
    expect(compareScenario(expected, sent(), blocked).all.missing).toEqual(["D-0102", "2025-10-27"]);
  });
});

describe("summarizeComparison", () => {
  const gaps = { missing: [], extra: [], extraDataset: [] };
  const scenario = (change: Partial<ComparedScenario>): ComparedScenario => ({ title: "a", passed: true, inputBlocked: false, sent: sent(), comparison: { all: gaps, writes: gaps }, ...change });

  it("examines the scenarios with a request, and compares the others too", () => {
    const all = { ...gaps, missing: ["x"] };
    const { examined, values } = summarizeComparison([scenario({}), scenario({ title: "b", passed: false, sent: sent({ requests: 0 }), comparison: { all, writes: gaps } })]);
    expect(examined).toBe(1);
    expect(values).toMatchObject({ missing: 1, missingOnPassed: 0 });
  });

  it("orders the findings before they are cut, and cuts the values at 250 characters with their length", () => {
    const long = "x".repeat(300);
    const { findings, values } = summarizeComparison([
      scenario({
        sent: sent({ unread: [{ method: "POST", url: "http://127.0.0.1:8100/b", reason: "empty-body" }], foreign: new Map([["http://candidate:8100", 2]]) }),
        comparison: { all: { missing: ["m"], extra: [long, "REMIS"], extraDataset: ["REMIS"] }, writes: { missing: ["m", "w"], extra: [], extraDataset: [] } },
      }),
    ]);
    expect(findings).toEqual([
      { kind: "unread-body", scenario: "a", method: "POST", url: "http://127.0.0.1:8100/b", reason: "empty-body" },
      { kind: "foreign-origin", origin: "http://candidate:8100", requests: 2, scenarios: 1 },
      { kind: "extra-dataset", scenario: "a", on: "all", value: "REMIS", length: 5 },
      { kind: "missing", scenario: "a", on: "all", value: "m", length: 1 },
      { kind: "missing", scenario: "a", on: "writes", value: "w", length: 1 },
      { kind: "extra", scenario: "a", on: "all", value: "x".repeat(250), length: 300 },
    ]);
    expect(values).toEqual({ missing: 1, extra: 2, extraDataset: 1, missingOnWrites: 2, extraOnWrites: 0, extraDatasetOnWrites: 0, missingOnPassed: 1, extraOnPassed: 2, unreadBodies: 1, foreignOrigins: 1 });
  });
});

// La porte entière, sur le résultat de l'oracle du candidat de référence. Les
// trois HAR copiés servent leurs scénarios ; les autres reçoivent une copie
// sans entrée du premier.
describe("harComparisonGate", () => {
  let rawDir = "";
  let resultFile = "";
  const harOf = (title: string) => join(rawDir, "oracle", oracleScenarios(report()).find((scenario) => scenario.title === title)?.har ?? "absent");
  beforeEach(() => {
    rawDir = mkdtempSync(join(tmpdir(), "har-comparison-"));
    resultFile = join(rawDir, "oracle.json");
    copyFileSync(absoluteFixturePath(REFERENCE_RUN), resultFile);
    cpSync(absoluteFixturePath(REFERENCE_HARS), join(rawDir, "oracle"), { recursive: true });
    const empty = readJsonFixture<SentHar>(`${REFERENCE_HARS}/search-search-empty-form-chromium/scenario.har`);
    empty.log.entries = [];
    for (const { title, har } of oracleScenarios(report())) {
      if (["receipt-agent", "search-empty-form", "sheet-save-brouillon"].includes(title)) continue;
      mkdirSync(dirname(join(rawDir, "oracle", har)), { recursive: true });
      writeFileSync(join(rawDir, "oracle", har), JSON.stringify(empty));
    }
  });
  afterEach(() => rmSync(rawDir, { recursive: true, force: true }));
  const run = () => runGates([harComparisonGate as Parameters<typeof runGates>[0][number]], { rawDir, candidateUrl: "http://127.0.0.1:8100", oracle: { resultFile, harFiles: [] } } as unknown as GateContext);

  it("finds no gap in the scenarios of the reference candidate, and the others all missing", async () => {
    const [result] = await run();
    expect(result).toMatchObject({ kind: "measured", outcome: "measured", examined: 3, values: { extra: 0, extraDataset: 0, unreadBodies: 0, foreignOrigins: 0 } });
    const detail = JSON.parse(readFileSync(join(rawDir, "gates/har-comparison/comparison.json"), "utf8")) as { scenarios: ComparedScenario[] };
    for (const title of ["receipt-agent", "search-empty-form", "sheet-save-brouillon"]) {
      expect(detail.scenarios.find((scenario) => scenario.title === title)?.comparison.all).toEqual({ missing: [], extra: [], extraDataset: [] });
    }
    expect(detail.scenarios.find(({ title }) => title === "search-status")?.comparison.all.missing).toEqual(["REMIS"]);
    expect(Object.keys(result?.raw ?? {})).toHaveLength(39);
  });

  it("stays measured on a body it cannot read", async () => {
    copyFileSync(absoluteFixturePath("probe133-2d0d5ef/probe.har"), harOf("search-status"));
    const [result] = await run();
    expect(result).toMatchObject({ outcome: "measured", examined: 4, values: { unreadBodies: 7, foreignOrigins: 1 } });
    expect(result?.findings[0]).toMatchObject({ kind: "unread-body" });
  });

  it("is not evaluable without any request of the candidate", async () => {
    for (const title of ["receipt-agent", "search-empty-form", "sheet-save-brouillon"]) copyFileSync(harOf("search-status"), harOf(title));
    expect((await run())[0]).toMatchObject({ outcome: "not-evaluable", examined: 0, values: { missing: 52 } });
  });

  it("is a bench error before the candidate if a cited HAR is absent, or if oracle.json has no salt", async () => {
    rmSync(harOf("search-status"));
    expect((await run())[0]).toMatchObject({ outcome: "errored", error: { stage: "before-candidate" } });
    copyFileSync(harOf("search-empty-form"), harOf("search-status"));
    const { salt: _, ...metadata } = report().config.metadata as Record<string, unknown>;
    writeFileSync(resultFile, JSON.stringify({ ...report(), config: { ...report().config, metadata } }));
    expect((await run())[0]).toMatchObject({ outcome: "errored", error: { stage: "before-candidate", message: "oracle.json has no salt" } });
  });

  it("is an error on the candidate if the content of a HAR is not readable: it comes from its traffic", async () => {
    writeFileSync(harOf("search-status"), "{");
    expect((await run())[0]).toMatchObject({ outcome: "errored", error: { stage: "on-candidate" } });
  });
});
