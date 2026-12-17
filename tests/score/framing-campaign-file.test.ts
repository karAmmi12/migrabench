// Les champs du fichier d'une campagne qui a un second gel (spec 07,
// « Configurations et campagne » ; revue de conception de #310, points 1, 5,
// 6, 8 et 11, validée par Karim le 16/12).
//
// Fixtures : le vrai fichier de la campagne AS-IS et ses vraies mesures
// comptées à fcd6236 (results/counted/), auxquels le test ajoute les champs du
// second gel.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CampaignFile, checkCampaign, checkPreviousCampaign, checkSecondFreezeFields } from "../../score/campaign-file.ts";
import { ROOT } from "../../shared/root.ts";
import { versionedMeasures } from "./score-variants.ts";

const AS_IS = "results/campaigns/20261211-fcd6236-as-is.json";
const asIs = JSON.parse(readFileSync(join(ROOT, AS_IS), "utf8")) as CampaignFile;
const versioned = versionedMeasures();
const atBench = versioned.filter(({ input: { measure } }) => measure.counted && measure.environment["benchCommit"] === asIs.benchCommit);
const digest = (n: number) => `sha256:${String(n).repeat(64).slice(0, 64)}`;
const FILES = new Map(atBench.map(({ path }, index) => [path, { "measure.json": digest(index % 10), "oracle.json": digest((index + 1) % 10) }]));
const measureFiles = (path: string) => FILES.get(path);
const G2 = "1".repeat(40);

const framed = (extra: Partial<CampaignFile> = {}): CampaignFile => ({
  ...asIs,
  secondFreeze: G2,
  betweenFreezes: [{ commit: "2".repeat(40), pr: 310, files: ["score/freeze.ts"], reason: "second freeze" }],
  configurations: ["results/configurations/claude-code-without-framing.json"],
  kitCampaign: "prompts/framing/campaign.json",
  previousCampaign: { file: AS_IS, digest: digest(3) },
  measures: atBench.map(({ path }) => ({ path, files: FILES.get(path)! })),
  refusedConditions: [],
  ...extra,
});

describe("the fields of a campaign with a second freeze", () => {
  it("are accepted when they list every counted measure of the bench commit, at its digests", () => {
    expect(atBench).toHaveLength(15);
    expect(() => checkSecondFreezeFields(framed(), versioned, measureFiles)).not.toThrow();
  });

  it("refuse a counted measure of the bench commit left out, or one more (witnesses)", () => {
    const [first, ...rest] = framed().measures!;
    expect(() => checkSecondFreezeFields(framed({ measures: rest }), versioned, measureFiles)).toThrow(`The campaign leaves out ${first!.path}, a counted measure of its bench commit, from its measures`);
    const other = versioned.find(({ input: { measure } }) => measure.environment["benchCommit"] !== asIs.benchCommit)!;
    expect(() => checkSecondFreezeFields(framed({ measures: [...framed().measures!, { path: other.path, files: { "measure.json": digest(1) } }] }), versioned, (path) => (path === other.path ? { "measure.json": digest(1) } : measureFiles(path)))).toThrow(`The campaign lists ${other.path} in its measures, which is not a counted measure of its bench commit`);
  });

  it("refuse a different digest, or measures that cannot be read (witnesses)", () => {
    const [first, ...rest] = framed().measures!;
    expect(() => checkSecondFreezeFields(framed({ measures: [{ ...first!, files: { ...first!.files, "oracle.json": digest(9) === first!.files["oracle.json"] ? digest(8) : digest(9) } }, ...rest] }), versioned, measureFiles)).toThrow(`The campaign lists ${first!.path} with other files or digests than it has`);
    expect(() => checkSecondFreezeFields(framed(), versioned, undefined)).toThrow("The digests of the measures of a campaign with a second freeze are not given");
  });

  it("refuse a malformed second freeze, change between the freezes, previous campaign or list of refused readings", () => {
    expect(() => checkSecondFreezeFields(framed({ secondFreeze: "g2" }), versioned, measureFiles)).toThrow("The campaign gives no commit of the second freeze (secondFreeze)");
    expect(() => checkSecondFreezeFields(framed({ betweenFreezes: [{ commit: "2".repeat(40), pr: 310, files: [], reason: "x" }] }), versioned, measureFiles)).toThrow("The campaign lists a change between the freezes without commit, pull request, files or reason");
    expect(() => checkSecondFreezeFields(framed({ previousCampaign: { file: AS_IS, digest: "md5" } }), versioned, measureFiles)).toThrow("The campaign gives a previous campaign without its file and sha256");
    const { previousCampaign: _previous, ...noPrevious } = framed();
    expect(() => checkSecondFreezeFields(noPrevious, versioned, measureFiles)).toThrow("The campaign gives a previous campaign without its file and sha256");
    const { refusedConditions: _, ...without } = framed();
    expect(() => checkSecondFreezeFields(without, versioned, measureFiles)).toThrow("The campaign gives no list of its refused readings of conditions (refusedConditions)");
    expect(() => checkSecondFreezeFields(framed({ refusedConditions: ["results/other/x"] }), versioned, measureFiles)).toThrow("The campaign lists a refused reading out of results/conditions/: results/other/x");
  });

  it("are refused on a campaign without a second freeze (witness)", () => {
    const { secondFreeze: _, ...rest } = framed();
    expect(() => checkSecondFreezeFields(rest, versioned, measureFiles)).toThrow("A campaign without a second freeze carries betweenFreezes, configurations, kitCampaign, previousCampaign, measures, refusedConditions");
    expect(() => checkSecondFreezeFields(asIs, versioned, measureFiles)).not.toThrow();
  });

  it("are checked by checkCampaign, before anything else of the second freeze (witness)", () => {
    const { secondFreeze: _, ...rest } = framed();
    expect(() => checkCampaign(rest, versioned)).toThrow("A campaign without a second freeze carries");
  });
});

describe("the first freeze of a campaign that follows the AS-IS one (spec review of #310)", () => {
  const next = (extra: Partial<CampaignFile> = {}) => framed({ benchCommit: "3".repeat(40), ...extra });

  it("is G1 of the AS-IS campaign, with its two admitted fixes as they are", () => {
    expect(() => checkPreviousCampaign(next(), asIs)).not.toThrow();
    expect(() => checkPreviousCampaign(next({ admittedFixes: [...asIs.admittedFixes!, { commit: "4".repeat(40), pr: 400, reason: "fix" }] }), asIs)).not.toThrow();
  });

  it("refuses another G1: a later one shortens the window of betweenFreezes (witness)", () => {
    expect(() => checkPreviousCampaign(next({ criteriaFreeze: "5".repeat(40) }), asIs)).toThrow(`The campaign has criteria freeze ${"5".repeat(40)}, where ${AS_IS}, which it follows, has ${asIs.criteriaFreeze}`);
  });

  it("refuses admitted fixes that leave out or change those of the AS-IS campaign (witnesses)", () => {
    const [first, second] = asIs.admittedFixes!;
    for (const admittedFixes of [[second!], [{ ...first!, reason: "other" }, second!], []]) {
      expect(() => checkPreviousCampaign(next({ admittedFixes }), asIs), JSON.stringify(admittedFixes)).toThrow(`The admitted fixes of the campaign do not start with those of ${AS_IS}, as they are`);
    }
  });
});
