// Fichier de campagne et refus d'une campagne incohérente (spec de l'étape 5,
// « Campagne et relevés bruités », #200, points A1 à A4 de la revue de
// conception, validés par Karim le 03/12, avec la correction sur
// `environment.imageContexts`).
//
// Fixtures : la vraie mesure de référence de l'exécution 46787663351, au
// commit 4658b8a (tests/fixtures/ci46787663351/PROVENANCE.md), déclinée en
// cinq mesures comptées qui ne diffèrent que par leur identifiant, puis par le
// seul champ que chaque test regarde.
import { describe, expect, it } from "vitest";
import { type CampaignFile, checkCampaign, type VersionedMeasure } from "../../score/campaign-file.ts";
import { FULL_REGISTRY_MEASURES, variant } from "../real-fixtures.ts";
import { type Input, input, withResults } from "./score-variants.ts";

const BASE = input(FULL_REGISTRY_MEASURES.reference);
const COMMIT = "4658b8ab1869b9226aa410b07f444cc8681c4b8d";
const CALIBRATION = { file: "results/calibration/20261124T232316Z-aeb3037-ci45509307133.1-1.json", digest: "sha256:0cd1bfcf0fadd21658abdd4fdf67d49917954aa0922af15d532f6a99f27be9dc" };

function counted(index: number, change: (measure: Input["measure"]) => void = () => {}): VersionedMeasure {
  const measureId = `2026120${index}T000000Z-4658b8a-reference-candidate`;
  const measure = variant(BASE.measure, (copy) => {
    copy.measureId = measureId;
    copy.counted = true;
    change(copy);
  });
  return { path: `results/counted/${measureId}`, input: { measure, oracle: BASE.oracle } };
}

const five = () => [1, 2, 3, 4, 5].map((index) => counted(index));
const fileFor = (measures: readonly VersionedMeasure[], extra: Partial<CampaignFile> = {}): CampaignFile => ({
  format: "campaign/1",
  benchCommit: COMMIT,
  calibration: CALIBRATION,
  references: measures.map(({ path }) => path),
  remeasured: [],
  ...extra,
});

describe("a campaign file", () => {
  it("is accepted with five counted, completed references of one commit and one calibration", () => {
    const measures = five();
    const campaign = checkCampaign(fileFor(measures), measures);

    expect(campaign.references.map(({ measure }) => measure.measureId)).toEqual(measures.map(({ input: { measure } }) => measure.measureId));
    expect(campaign.readings.noisy.some(({ gate }) => gate === "lighthouse")).toBe(true);
  });

  it.each([
    ["a divergent bench commit", (measure: Input["measure"]) => void (measure.environment.benchCommit = "52303ae0f25774b3422c0fd7008e0f1e6a7f4c6c"), "bench commit"],
    ["a divergent calibration", (measure: Input["measure"]) => void ((measure.environment.limits as { calibration: { digest: string } }).calibration.digest = "sha256:0000"), "calibration"],
    ["a divergent image context", (measure: Input["measure"]) => void ((measure.environment.imageContexts as Record<string, string>).legacy = "sha256:0000"), "image contexts"],
    ["no image context", (measure: Input["measure"]) => void delete (measure.environment as { imageContexts?: unknown }).imageContexts, "image contexts"],
    ["a modified worktree", (measure: Input["measure"]) => void (measure.environment.worktree = "modified"), "worktree"],
    ["a diagnostic measure", (measure: Input["measure"]) => void (measure.counted = false), "not counted"],
  ])("is refused with %s in one measure", (_, change, message) => {
    const measures = [...five().slice(0, 4), counted(5, change)];
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow(message);
  });

  it("is refused when the measures do not match what it declares", () => {
    const measures = five();
    expect(() => checkCampaign(fileFor(measures, { benchCommit: "52303ae0f25774b3422c0fd7008e0f1e6a7f4c6c" }), measures)).toThrow("bench commit");
    expect(() => checkCampaign(fileFor(measures, { calibration: { ...CALIBRATION, digest: "sha256:0000" } }), measures)).toThrow("calibration");
  });

  it("is refused without exactly five references", () => {
    const measures = five().slice(0, 4);
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow("4 reference measures, where a campaign has 5");
  });

  it("is refused when it leaves out a counted reference measure of its commit (A2)", () => {
    const measures = [...five(), counted(6)];
    expect(() => checkCampaign(fileFor(measures.slice(0, 5)), measures)).toThrow(`leaves out ${measures[5]!.path}`);
  });

  it("lists an invalid measure apart as remeasured, and refuses any other remeasure (A2)", () => {
    const invalid = counted(6, (measure) => void (measure.verdict = { category: "invalid", reason: "interrupted" }));
    const measures = [...five(), invalid];
    const accepted = checkCampaign(fileFor(measures.slice(0, 5), { remeasured: [{ measure: invalid.path, reason: "interrupted" }] }), measures);
    expect(accepted.remeasured).toEqual([{ measure: invalid.path, reason: "interrupted" }]);

    const completed = counted(6);
    const others = [...five(), completed];
    expect(() => checkCampaign(fileFor(others.slice(0, 5), { remeasured: [{ measure: completed.path, reason: "slow" }] }), others)).toThrow("is not invalid");
  });

  it("is refused with a reference that is not completed (A2)", () => {
    const measures = [...five().slice(0, 4), counted(5, (measure) => void (measure.verdict = { category: "stack-down-while-candidate", reason: "stack-down-while-candidate" }))];
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow("is not completed");
  });

  it("is refused with a reference that does not plant a trap (A3, C3)", () => {
    const measures = five();
    const odd = withResults(measures[2]!.input as Input, { "xss executed/search": { outcome: "passed", findings: [] } });
    measures[2] = { ...measures[2]!, input: odd };
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow("does not plant traps");
  });

  it("is refused with a judging HAR counter above 0 in one reference (C2)", () => {
    const measures = five();
    const odd = withResults(measures[2]!.input as Input, { "har-comparison business-values": { values: { ...(measures[2]!.input.measure.gates!.find(({ gate }) => gate === "har-comparison")!.values), unreadBodies: 1 } } });
    measures[2] = { ...measures[2]!, input: odd };
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow("unreadBodies 1");
  });
});
