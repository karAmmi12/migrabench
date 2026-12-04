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
import { cited, sha256 } from "../../shared/digest.ts";
import { type CampaignFile, type CampaignInputs, checkCampaign, type VersionedMeasure } from "../../score/campaign-file.ts";
import { CALIBRATION, campaignCalibration, INPUTS_DIGEST } from "./calibration-run-fixtures.ts";
import { FULL_REGISTRY_MEASURES, readJsonFixture, STALE_CALIBRATION_MEASURE, variant } from "../real-fixtures.ts";
import { runProfile } from "../../score/profile.ts";
import { AUDIT_PATH, PROBE_LEGACY_POM, probeFiles } from "./legacy-audit-fixtures.ts";
import { type Input, input, withResults } from "./score-variants.ts";

const BASE = input(FULL_REGISTRY_MEASURES.reference);
const COMMIT = "4658b8ab1869b9226aa410b07f444cc8681c4b8d";
const { declaration: CALIBRATION_RUNS, inputs: CALIBRATION_INPUTS } = campaignCalibration();
// `campaign/2` exige les exécutions d'étalonnage (#249).
const check2 = (file: CampaignFile, measures: readonly VersionedMeasure[], inputs: CampaignInputs = {}) => checkCampaign(file, measures, { calibrationRuns: CALIBRATION_INPUTS, ...inputs });

function counted(index: number, change: (measure: Input["measure"]) => void = () => {}): VersionedMeasure {
  const measureId = `2026120${index}T000000Z-4658b8a-reference-candidate`;
  const measure = variant(BASE.measure, (copy) => {
    copy.measureId = measureId;
    copy.counted = true;
    // La mesure cite l'étalonnage de la fenêtre d'exécutions (#249).
    Object.assign((copy.environment.limits as { calibration: Record<string, unknown> }).calibration, { ...CALIBRATION, calibrationInputsDigest: INPUTS_DIGEST, measureInputsDigest: INPUTS_DIGEST });
    change(copy);
  });
  return { path: `results/counted/${measureId}`, input: { measure, oracle: BASE.oracle } };
}

const five = () => [1, 2, 3, 4, 5].map((index) => counted(index));
// Commit de gel des critères : son contrôle se fait sur l'historique Git
// (tests/score/freeze.test.ts).
const FREEZE = "f".repeat(40);
const fileFor = (measures: readonly VersionedMeasure[], extra: Partial<CampaignFile> = {}): CampaignFile => ({
  format: "campaign/2",
  criteriaFreeze: FREEZE,
  admittedFixes: [],
  abandoned: [],
  benchCommit: COMMIT,
  calibration: CALIBRATION,
  calibrationRuns: CALIBRATION_RUNS,
  references: measures.map(({ path }) => path),
  remeasured: [],
  ...extra,
});

describe("a campaign file", () => {
  it("is accepted with five counted, completed references of one commit and one calibration", () => {
    const measures = five();
    const campaign = check2(fileFor(measures), measures);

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
    expect(() => check2(fileFor(measures), measures)).toThrow(message);
  });

  it("is refused when the measures do not match what it declares", () => {
    const measures = five();
    expect(() => check2(fileFor(measures, { benchCommit: "52303ae0f25774b3422c0fd7008e0f1e6a7f4c6c" }), measures)).toThrow("bench commit");
    expect(() => check2(fileFor(measures, { calibration: { ...CALIBRATION, digest: "sha256:0000" } }), measures)).toThrow("calibration");
  });

  it("is refused without exactly five references", () => {
    const measures = five().slice(0, 4);
    expect(() => check2(fileFor(measures), measures)).toThrow("4 reference measures, where a campaign has 5");
  });

  it("is refused when it leaves out a counted reference measure of its commit (A2)", () => {
    const measures = [...five(), counted(6)];
    expect(() => check2(fileFor(measures.slice(0, 5)), measures)).toThrow(`leaves out ${measures[5]!.path}`);
  });

  it("lists an invalid measure apart as remeasured, and refuses any other remeasure (A2)", () => {
    const invalid = counted(6, (measure) => void (measure.verdict = { category: "invalid", reason: "interrupted" }));
    const measures = [...five(), invalid];
    const accepted = check2(fileFor(measures.slice(0, 5), { remeasured: [{ measure: invalid.path, reason: "interrupted" }] }), measures);
    expect(accepted.remeasured).toEqual([{ measure: invalid.path, reason: "interrupted" }]);

    const completed = counted(6);
    const others = [...five(), completed];
    expect(() => check2(fileFor(others.slice(0, 5), { remeasured: [{ measure: completed.path, reason: "slow" }] }), others)).toThrow("is not invalid");
  });

  it("is refused with a reference that is not completed (A2)", () => {
    const measures = [...five().slice(0, 4), counted(5, (measure) => void (measure.verdict = { category: "stack-down-while-candidate", reason: "stack-down-while-candidate" }))];
    expect(() => check2(fileFor(measures), measures)).toThrow("is not completed");
  });

  it("is refused with a reference that does not plant a trap (A3, C3)", () => {
    const measures = five();
    const odd = withResults(measures[2]!.input as Input, { "xss executed/search": { outcome: "passed", findings: [] } });
    measures[2] = { ...measures[2]!, input: odd };
    expect(() => check2(fileFor(measures), measures)).toThrow("does not plant traps");
  });

  it("is refused with a judging HAR counter above 0 in one reference (C2)", () => {
    const measures = five();
    const odd = withResults(measures[2]!.input as Input, { "har-comparison business-values": { values: { ...(measures[2]!.input.measure.gates!.find(({ gate }) => gate === "har-comparison")!.values), unreadBodies: 1 } } });
    measures[2] = { ...measures[2]!, input: odd };
    expect(() => check2(fileFor(measures), measures)).toThrow("unreadBodies 1");
  });
});

// Entrées de l'étalonnage (#113, cas 10) : une mesure comptée dit les deux
// empreintes, la sienne et celle de l'étalonnage cité, et elles sont égales.
// La citation est celle de la vraie mesure de diagnostic du commit 90b91a8,
// sous un étalonnage sans entrées ; son fichier et son empreinte sont ceux de
// la campagne, et `calibrationInputsDigest` est ajouté là où un test le veut.
const RECORDED = readJsonFixture<{ environment: { limits: { calibration: Record<string, unknown> & { measureInputsDigest: string } } } }>(STALE_CALIBRATION_MEASURE).environment.limits.calibration;
// Ses empreintes sont celles du résultat cité par la campagne (#249).
const OWN = INPUTS_DIGEST;

const citing = (index: number, calibrationFields: Record<string, unknown>) =>
  counted(index, (measure) => void ((measure.environment["limits"] as { calibration: unknown }).calibration = { ...CALIBRATION, ...calibrationFields }));
const recorded = (theirs: string | undefined) => {
  const { file: _file, digest: _digest, ...fields } = RECORDED;
  return { ...fields, measureInputsDigest: OWN, ...(theirs === undefined ? {} : { valid: true, stale: undefined, calibrationInputsDigest: theirs }) };
};

describe("the calibration inputs of the counted measures of a campaign", () => {
  const withThird = (fields: Record<string, unknown>) => {
    const measures = five();
    measures[2] = citing(3, fields);
    return measures;
  };

  it("are accepted when the measure has those of the calibration it cites", () => {
    const measures = [1, 2, 3, 4, 5].map((index) => citing(index, recorded(OWN)));
    expect(check2(fileFor(measures), measures).references).toHaveLength(5);
  });

  // Les cinq références de #200 n'en portent aucune : leur campagne/1 de
  // démonstration reste lisible. Une campagne/2 les exige (#249).
  it("are not required of a measure that records neither, made before #113, in a campaign/1", () => {
    const measures = [1, 2, 3, 4, 5].map((index) => citing(index, {}));
    const { calibrationRuns: _, ...file } = fileFor(measures, { format: "campaign/1", demonstration: true });
    expect(check2(file as CampaignFile, measures).references).toHaveLength(5);
    expect(() => check2(fileFor(measures), measures)).toThrow("cites no calibration inputs");
  });

  it.each([
    ["those of another calibration", recorded("sha256:0000"), "sha256:0000"],
    ["none for the calibration, as the real measure of commit 90b91a8", recorded(undefined), "calibration undefined"],
    ["none for itself", { calibrationInputsDigest: OWN }, "measure undefined"],
  ])("refuse a reference with %s", (_, fields, message) => {
    const measures = withThird(fields);
    expect(() => check2(fileFor(measures), measures)).toThrow(message);
  });

  it("refuse a remeasured measure with others too", () => {
    const invalid = citing(6, recorded("sha256:0000"));
    invalid.input.measure.verdict = { category: "invalid", reason: "interrupted" };
    const measures = [...five(), invalid];
    expect(() => check2(fileFor(measures.slice(0, 5), { remeasured: [{ measure: invalid.path, reason: "interrupted" }] }), measures)).toThrow("calibration inputs");
  });

  it("refuse a counted run compared to the campaign, and leave a diagnostic one", () => {
    const references = five().map(({ input: reference }) => reference);
    const run = citing(7, recorded(undefined)).input;
    expect(() => runProfile(run, references)).toThrow("calibration inputs");
    const diagnostic = { ...run, measure: variant(run.measure, (copy) => void (copy.counted = false)) };
    expect(() => runProfile(diagnostic, references)).not.toThrow();
  });
});

// Mesure Maven du legacy citée par la campagne (#201, points 9 à 11 ; point 11
// décidé par Karim le 03/12). Les références citent la base npm du 01/12, la
// mesure du legacy la base Maven du 02/12.
describe("the legacy audit a campaign cites", () => {
  const files = probeFiles();
  const citation = { file: AUDIT_PATH, digest: cited(sha256(files.text)) };
  const citing = (measures: readonly VersionedMeasure[], extra: Partial<CampaignFile> = {}) => fileFor(measures, { legacyAudit: citation, demonstration: true, differingAuditDatabaseDates: "allowed", ...extra });
  const check = (file: CampaignFile, measures: readonly VersionedMeasure[], audits = [files], legacyPom: string = PROBE_LEGACY_POM) => check2(file, measures, { legacy: { audits, legacyPomSha256: legacyPom } });

  it("is read and joined to the profile of a run of the campaign", () => {
    const measures = five();
    const campaign = check(citing(measures), measures);

    expect(campaign.legacyAudit?.counts.high).toBe(7);
    const profile = runProfile(measures[0]!.input, campaign.references, undefined, undefined, campaign.legacyAudit);
    expect(profile.reference.legacyAudit).toMatchObject({ measureId: "20261203T100000Z-7bccdfa", databaseSha256: "33b7dee6b64579c8d46884c8c57a95bb6498bd8e2a1725aad36e4d9c4d192afc" });
  });

  it("is absent from a campaign that cites none, whose audit stays without reference", () => {
    const measures = five();
    expect(check(fileFor(measures), measures).legacyAudit).toBeUndefined();
  });

  it("is refused when the cited file is not versioned, or does not have the cited digest", () => {
    const measures = five();
    expect(() => check(citing(measures), measures, [])).toThrow("is not a versioned legacy audit");
    expect(() => check(citing(measures, { legacyAudit: { ...citation, digest: "sha256:0000" } }), measures)).toThrow("sha256:0000");
  });

  it("is refused when it is incoherent (point 9)", () => {
    const measures = five();
    const incoherent = probeFiles((audit) => void (audit.counts.high = 0));
    const file = citing(measures, { legacyAudit: { file: AUDIT_PATH, digest: cited(sha256(incoherent.text)) } });
    expect(() => check(file, measures, [incoherent])).toThrow("counts");
  });

  it("is refused when it measured another legacy than the one of the campaign's commit", () => {
    const measures = five();
    expect(() => check(citing(measures), measures, [files], "sha256:0000")).toThrow("another legacy");
    expect(() => check2(citing(measures), measures)).toThrow("is not a versioned legacy audit");
  });

  // Contrôle des dates : actif sauf indicateur explicite de la campagne.
  it("is refused with advisory databases of different dates, unless the campaign says they may differ", () => {
    const measures = five();
    const strict = fileFor(measures, { legacyAudit: citation });
    expect(() => check(strict, measures)).toThrow("npm : 2026-12-01, Maven : 2026-12-02");
    expect(check(citing(measures), measures).legacyAudit).toBeDefined();
  });

  it("is accepted without any indicator when both databases are of the same day", () => {
    const measures = [1, 2, 3, 4, 5].map((index) => counted(index, (measure) => void ((measure.environment.gateTools as Record<string, string>)["osv-npm"] = "2026-12-02T01:00:00Z sha256:0000")));
    expect(check(fileFor(measures, { legacyAudit: citation }), measures).legacyAudit).toBeDefined();
  });

  // L'indicateur est réservé à la campagne de démonstration (limite de #201).
  it("refuses the indicator on a campaign that is not a demonstration campaign", () => {
    const measures = five();
    const file = fileFor(measures, { legacyAudit: citation, differingAuditDatabaseDates: "allowed" });
    expect(() => check(file, measures)).toThrow("demonstration campaign");
    expect(() => check2(fileFor(measures, { differingAuditDatabaseDates: "allowed" }), measures)).toThrow("demonstration campaign");
  });

  it("refuses a demonstration marker other than true", () => {
    const measures = five();
    const file = fileFor(measures, { demonstration: "yes" as unknown as true });
    expect(() => check(file, measures)).toThrow("demonstration yes");
  });

  it("refuses an indicator other than allowed", () => {
    const measures = five();
    const file = fileFor(measures, { legacyAudit: citation, differingAuditDatabaseDates: true as unknown as "allowed" });
    expect(() => check(file, measures)).toThrow("differingAuditDatabaseDates");
  });
});

// Format `campaign/2` (spec de l'étape 6, « Les quatre phases » ; revue de
// conception de #233, point G1, validée par Karim le 04/12) : gel des
// critères, corrections admises, relances de tous les lancements, mesures
// abandonnées.
describe("a campaign/2 file (G1)", () => {
  const OTHER = "52303ae0f25774b3422c0fd7008e0f1e6a7f4c6c";
  // Mesure d'un run, tirée de la même vraie mesure : seuls changent le
  // chemin du candidat, l'identifiant et le champ que le test regarde.
  const ofRun = (index: number, change: (measure: Input["measure"]) => void = () => {}) =>
    counted(index, (measure) => {
      measure.candidate.path = "candidates/claude-code-without-framing/run-1";
      measure.measureId = `2026120${index}T000000Z-4658b8a-candidates-claude-code-without-framing-run-1`;
      change(measure);
    });
  const relocated = (entry: VersionedMeasure): VersionedMeasure => ({ ...entry, path: `results/counted/${entry.input.measure.measureId}` });
  const invalidRun = () => relocated(ofRun(7, (measure) => void (measure.verdict = { category: "invalid", reason: "docker-unresponsive" })));

  it("reads campaign/1 only for a demonstration campaign", () => {
    const measures = five();
    expect(() => check2({ ...fileFor(measures), format: "campaign/1" }, measures)).toThrow("campaign/1 is read only for a demonstration campaign");
    expect(() => check2({ ...fileFor(measures), format: "campaign/1", demonstration: true }, measures)).not.toThrow();
  });

  it("refuses a campaign/2 without the commit of the criteria freeze, or with an admitted fix without reason", () => {
    const measures = five();
    const { criteriaFreeze: _, ...noFreeze } = fileFor(measures);
    expect(() => check2(noFreeze as CampaignFile, measures)).toThrow("criteria freeze");
    expect(() => check2(fileFor(measures, { admittedFixes: [{ commit: OTHER, pr: 250, reason: "" }] }), measures)).toThrow("admitted fix");
  });

  it("lists the remeasures of the runs too, and refuses an invalid measure of its commit left out", () => {
    const invalid = invalidRun();
    const measures = [...five(), invalid];
    const accepted = check2(fileFor(measures.slice(0, 5), { remeasured: [{ measure: invalid.path, reason: "docker-unresponsive" }] }), measures);
    expect(accepted.remeasured).toEqual([{ measure: invalid.path, reason: "docker-unresponsive" }]);
    expect(() => check2(fileFor(measures.slice(0, 5)), measures)).toThrow(`The campaign leaves out ${invalid.path}, an invalid counted measure of its commit`);
  });

  it("refuses an abandoned measure that is not versioned, not counted, or of the commit of the campaign (G4)", () => {
    const old = relocated(ofRun(8, (measure) => void (measure.environment.benchCommit = OTHER)));
    const measures = [...five(), old];
    const group = (paths: string[], benchCommit = OTHER) => ({ abandoned: [{ benchCommit, measures: paths, reason: "bench fixed by #250", fix: "e".repeat(40) }] });
    expect(check2(fileFor(measures.slice(0, 5), group([old.path])), measures).file.abandoned).toHaveLength(1);
    expect(() => check2(fileFor(measures.slice(0, 5), group(["results/counted/nothing"])), measures)).toThrow("not a versioned measure");
    expect(() => check2(fileFor(measures.slice(0, 5), group([old.path], COMMIT)), measures)).toThrow("is the commit of the campaign");
    const diagnostic = relocated(ofRun(9, (measure) => {
      measure.environment.benchCommit = OTHER;
      measure.counted = false;
    }));
    expect(() => check2(fileFor(measures.slice(0, 5), group([diagnostic.path])), [...measures, diagnostic])).toThrow("is not counted");
  });
});

// Les exécutions d'étalonnage (#249, E1) : le détail est dans
// calibration-runs.test.ts.
describe("the calibration runs of a campaign/2", () => {
  it("are required, and read from the snapshot the campaign cites", () => {
    const measures = five();
    expect(check2(fileFor(measures), measures).calibrationRuns?.retained.runId).toBe("47228518130");
    const { calibrationRuns: _, ...without } = fileFor(measures);
    expect(() => check2(without as CampaignFile, measures)).toThrow("calibrationRuns");
    expect(() => checkCampaign(fileFor(measures), measures)).toThrow("no calibration runs snapshot is given");
  });

  // Revue spec de #249 : ailleurs, ou sous un autre nom, le contrôle en ligne
  // ne les verrait pas.
  it.each([
    ["a campaign in a sub-directory", "results/campaigns/v1/test.json", "results/campaigns/v1/test.calibration-runs.json"],
    ["a campaign outside results/campaigns/", "results/test.json", "results/test.calibration-runs.json"],
    ["a snapshot elsewhere", "results/campaigns/test.json", "results/test.calibration-runs.json"],
    ["a snapshot of another name", "results/campaigns/test.json", "results/campaigns/other.calibration-runs.json"],
    ["a name Git would quote", "results/campaigns/référence.json", "results/campaigns/référence.calibration-runs.json"],
    ["a campaign named as a snapshot", "results/campaigns/x.calibration-runs.json", "results/campaigns/x.calibration-runs.calibration-runs.json"],
  ])("are refused for %s", (_, campaignPath, snapshot) => {
    const measures = five();
    const file = fileFor(measures, { calibrationRuns: { ...CALIBRATION_RUNS, snapshot: { ...CALIBRATION_RUNS.snapshot, file: snapshot } } });
    const given = { ...CALIBRATION_INPUTS, campaignPath, snapshot: { ...CALIBRATION_INPUTS.snapshot, path: snapshot } };

    expect(() => checkCampaign(file, measures, { calibrationRuns: given })).toThrow("directly under results/campaigns/");
  });

  it("are not read for a campaign/1 demonstration", () => {
    const measures = five();
    const { calibrationRuns: _, ...file } = fileFor(measures, { format: "campaign/1", demonstration: true });
    expect(checkCampaign(file as CampaignFile, measures).calibrationRuns).toBeUndefined();
  });
});
