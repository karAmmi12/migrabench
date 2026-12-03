// Fichier de démonstration (#203) : les mesures de diagnostic du candidat
// d'essai sur le commit d'une campagne de démonstration, recontrôlées contre
// leurs empreintes et leur exécution de CI, puis présentées comme une
// configuration au profil d'outil.
//
// Fixtures : le vrai fichier results/demonstrations/20261203-25755f0-trial-
// claude-code-20261126.json et ses cinq mesures, copiées de l'artefact
// `measures-har` des exécutions 47001873716, 47002032782, 47002185559,
// 47002337751 et 47002499541 (workflow_dispatch de « Mesures » sur 25755f0,
// celles des cinq références de la campagne).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import { checkDemonstration, DEMONSTRATIONS, type DemonstrationFile, type DemonstrationMeasureText, trialSession } from "../../score/demonstration.ts";
import { toolProfile } from "../../score/tool-profile.ts";
import { CAMPAIGN_25755F0, campaign25755f0 } from "./score-variants.ts";

const FILE = `${DEMONSTRATIONS}/20261203-25755f0-trial-claude-code-20261126.json`;
const realFile = (): DemonstrationFile => JSON.parse(readFileSync(join(ROOT, FILE), "utf8")) as DemonstrationFile;
const realMeasures = (): DemonstrationMeasureText[] =>
  readdirSync(join(ROOT, DEMONSTRATIONS), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const path = `${DEMONSTRATIONS}/${name}`;
      return { path, measure: readFileSync(join(ROOT, path, "measure.json"), "utf8"), oracle: readFileSync(join(ROOT, path, "oracle.json"), "utf8") };
    });

const campaign = { path: CAMPAIGN_25755F0, campaign: campaign25755f0() };
const first = realFile().measures[0]!.measure;

// Une mesure du fichier, avec son measure.json modifié et ses empreintes
// recalculées : seul le contrôle visé peut la refuser.
function withMeasure(change: (measure: Record<string, unknown>) => void): { file: DemonstrationFile; measures: DemonstrationMeasureText[] } {
  const measures = realMeasures().map((entry) => {
    if (entry.path !== first) return entry;
    const measure = JSON.parse(entry.measure) as Record<string, unknown>;
    change(measure);
    return { ...entry, measure: JSON.stringify(measure) };
  });
  const file = realFile();
  const text = measures.find(({ path }) => path === first)!.measure;
  file.measures[0]!.measureDigest = cited(sha256(text));
  return { file, measures };
}

describe("the versioned demonstration of #203", () => {
  it("holds against its five measures and its campaign, as a configuration of five complete measures", () => {
    const configuration = checkDemonstration(realFile(), campaign, realMeasures());
    const profile = toolProfile(configuration);

    expect(configuration.runs.map(({ measure }) => measure)).toEqual(realFile().measures.map(({ measure }) => measure));
    expect(profile.complete).toHaveLength(5);
    expect(profile.campaign.demonstration).toBe(true);
    expect(profile.configuration).toEqual({ id: "trial-claude-code-20261126", tool: "claude-code", framing: "trial", directory: "fixtures/trial-candidates/claude-code-20261126" });
  });
});

describe("the cost of a demonstration (#225)", () => {
  it("counts one launch of the agent for the five measures of one candidate, never five", () => {
    const profile = toolProfile(checkDemonstration(realFile(), campaign, realMeasures()));

    expect(profile.cost.runs).toHaveLength(1);
    expect(profile.cost.runs[0]!.measureIds).toEqual(profile.complete);
    expect(profile.cost.lines.every(({ runs }) => runs === 1)).toBe(true);
  });
});

describe("the refusals of a demonstration file", () => {
  const check = (file: DemonstrationFile, measures = realMeasures(), given = campaign) => () => checkDemonstration(file, given, measures);

  it("refuses a campaign that is not a demonstration campaign: a trial candidate is never counted (ADR 0010)", () => {
    const { demonstration: _, differingAuditDatabaseDates: __, ...notDemonstration } = campaign.campaign.file;
    const counted = { path: CAMPAIGN_25755F0, campaign: { ...campaign.campaign, file: notDemonstration } };
    expect(check(realFile(), realMeasures(), counted)).toThrow(`Campaign ${CAMPAIGN_25755F0} is not a demonstration campaign: a demonstration only goes with one`);
  });

  it("refuses another campaign than the one it names", () => {
    expect(check({ ...realFile(), campaign: "results/campaigns/other.json" })).toThrow(`The demonstration names campaign results/campaigns/other.json, where ${CAMPAIGN_25755F0} is given`);
  });

  it("refuses a candidate that is not a trial candidate", () => {
    expect(check({ ...realFile(), candidate: "candidates/claude-code/run-1" })).toThrow("Candidate candidates/claude-code/run-1 is not a trial candidate of fixtures/trial-candidates/");
  });

  it("refuses a file whose digest is not the one of the versioned measure", () => {
    const file = realFile();
    file.measures[1]!.oracleDigest = `sha256:${"0".repeat(64)}`;
    expect(check(file)).toThrow(`The demonstration cites ${file.measures[1]!.measure}/oracle.json with digest sha256:${"0".repeat(64)}, where the file has`);
  });

  it("refuses a measure cited twice, or absent from results/demonstrations/", () => {
    const twice = realFile();
    twice.measures[1] = twice.measures[0]!;
    expect(check(twice)).toThrow(`The demonstration cites ${first} twice`);
    const absent = realFile();
    absent.measures[0]!.measure = `${DEMONSTRATIONS}/missing`;
    expect(check(absent)).toThrow(`The demonstration cites ${DEMONSTRATIONS}/missing, which is not a versioned demonstration measure`);
  });

  it("refuses to leave out a versioned measure of its candidate at its commit: no choosing among measures", () => {
    const file = realFile();
    const left = file.measures.pop()!;
    expect(check(file)).toThrow(`The demonstration leaves out ${left.measure}, a measure of its candidate at its commit`);
  });

  it("refuses a measure of another CI run than cited, a counted measure, another candidate, another commit, a dirty tree, another folder name", () => {
    const run = withMeasure((measure) => ((measure["environment"] as Record<string, unknown>)["ciRun"] = { runId: "1", attempt: 1, rank: 1 }));
    expect(check(run.file, run.measures)).toThrow(`Measure ${first.split("/").at(-1)} comes from CI run 1, where the demonstration cites 47001873716`);
    const counted = withMeasure((measure) => (measure["counted"] = true));
    expect(check(counted.file, counted.measures)).toThrow("is counted: a trial candidate is never counted (ADR 0010)");
    const other = withMeasure((measure) => ((measure["candidate"] as Record<string, unknown>)["path"] = "fixtures/trial-candidates/other/candidate"));
    expect(check(other.file, other.measures)).toThrow("is a measure of fixtures/trial-candidates/other/candidate, where the demonstration names fixtures/trial-candidates/claude-code-20261126/candidate");
    const commit = withMeasure((measure) => ((measure["environment"] as Record<string, unknown>)["benchCommit"] = "0".repeat(40)));
    expect(check(commit.file, commit.measures)).toThrow(`has bench commit ${"0".repeat(40)}, where the campaign has 25755f03b833dc2754c5ad3fb75bbafac6d41ec3`);
    const dirty = withMeasure((measure) => ((measure["environment"] as Record<string, unknown>)["worktree"] = "dirty"));
    expect(check(dirty.file, dirty.measures)).toThrow("has worktree dirty");
    const renamed = withMeasure((measure) => (measure["measureId"] = "elsewhere"));
    expect(check(renamed.file, renamed.measures)).toThrow(`Measure elsewhere is versioned in ${first}: a measure lives in the folder of its measureId`);
  });

  it("refuses a file in another format", () => {
    expect(check({ ...realFile(), format: "demonstration/0" as DemonstrationFile["format"] })).toThrow("A demonstration file is in format demonstration/0, where demonstration/1 is expected");
  });
});

describe("the session of the trial candidate (#203)", () => {
  const SESSION = "fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl";

  it("gives the tool version, the model and the start of the run, from the real journal", () => {
    expect(trialSession(readFileSync(join(ROOT, SESSION), "utf8"))).toEqual({ toolVersion: "2.1.332", model: "claude-sonnet-5-5", startedAt: "2026-11-26T15:45:46.874Z" });
  });

  it("refuses a journal without its init line or without any timestamp", () => {
    expect(() => trialSession('{"type":"assistant","timestamp":"2026-11-26T15:45:46.874Z"}')).toThrow("The session of the trial candidate has no init line");
    expect(() => trialSession('{"type":"system","subtype":"init","model":"m","claude_code_version":"1"}')).toThrow("The session of the trial candidate has no timestamp");
  });
});
