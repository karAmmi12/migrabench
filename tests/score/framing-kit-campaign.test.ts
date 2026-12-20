// Le kit et l'ancre des étalonnages d'une campagne qui a un second gel (spec
// 07, « Le contrôle des conditions » pour NCPU, « Le second gel » pour
// l'ancre ; revue de conception de #310, point 11, validée par Karim le
// 16/12).
//
// La VM est celle relevée le 04/12 (tests/score/agent-records.ts) ; NCPU vaut
// 14 au relevé du 14/12 (spec 07).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { campaignCalibrationFacts } from "../../score/calibration-runs-git.ts";
import { calibrationFreeze } from "../../score/calibration-runs.ts";
import type { CampaignFile } from "../../score/campaign-file.ts";
import { checkKitCampaign, FRAMING_KIT_CAMPAIGN_FORMAT, KIT_CAMPAIGN_FORMAT, KIT_CAMPAIGN_PATH, kitCampaignPath } from "../../score/kit-campaign.ts";
import { DOCKER_VM_OF_04_12 } from "./agent-records.ts";

const VM = { memoryBytes: DOCKER_VM_OF_04_12.vmMemoryBytes, desktop: DOCKER_VM_OF_04_12.desktop };
const PHASE_D = [{ reference: 1 }, { configuration: "x", rank: 1 }, { reference: 2 }, { reference: 3 }, { reference: 4 }, { reference: 5 }];
const KIT = { format: FRAMING_KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n: 1, dockerVm: { ...VM, ncpu: 14 }, phaseD: PHASE_D };
const G1 = "e86130b96994b9d8d1f2adc5dd0dc110d9749825";
const G2 = "1".repeat(40);
const campaign = (extra: Partial<CampaignFile>): CampaignFile => ({ format: "campaign/2", criteriaFreeze: G1, benchCommit: "2".repeat(40), calibration: { file: "x", digest: "y" }, references: [], remeasured: [], ...extra });

describe("the kit of a framed campaign (kit-campaign/2)", () => {
  it("reads the number of processors of the Docker VM", () => {
    expect(checkKitCampaign(KIT, "prompts/framing/campaign.json")).toEqual(KIT);
  });

  it("refuses a kit-campaign/2 without NCPU, and a kit-campaign/1 with one (witnesses)", () => {
    expect(() => checkKitCampaign({ ...KIT, dockerVm: VM }, "k.json")).toThrow("k.json gives no number of processors of the Docker VM (ncpu)");
    expect(() => checkKitCampaign({ ...KIT, dockerVm: { ...VM, ncpu: 0 } }, "k.json")).toThrow("(ncpu)");
    expect(() => checkKitCampaign({ ...KIT, format: KIT_CAMPAIGN_FORMAT }, "k.json")).toThrow(`k.json gives the number of processors of the Docker VM, which ${KIT_CAMPAIGN_FORMAT} does not carry`);
  });
});

describe("the kit a campaign names", () => {
  it("is the AS-IS kit for a campaign without a second freeze", () => {
    expect(kitCampaignPath(campaign({}))).toBe(KIT_CAMPAIGN_PATH);
  });

  it("is the kit of framing that a campaign with a second freeze names", () => {
    expect(kitCampaignPath(campaign({ secondFreeze: G2, kitCampaign: "prompts/framing/campaign.json" }))).toBe("prompts/framing/campaign.json");
  });

  it("refuses a campaign with a second freeze that names no kit, or one out of prompts/framing/, and a kit named without a second freeze (witnesses)", () => {
    expect(() => kitCampaignPath(campaign({ secondFreeze: G2 }))).toThrow("A campaign with a second freeze names its kit under prompts/framing/ (kitCampaign)");
    expect(() => kitCampaignPath(campaign({ secondFreeze: G2, kitCampaign: KIT_CAMPAIGN_PATH }))).toThrow("(kitCampaign)");
    expect(() => kitCampaignPath(campaign({ kitCampaign: "prompts/framing/campaign.json" }))).toThrow("A campaign without a second freeze has the kit of prompts/as-is/ and names none");
  });
});

describe("the anchor of the calibration runs", () => {
  it("is G2 for a campaign with a second freeze, and stays G1 for the AS-IS campaign", () => {
    expect(calibrationFreeze(campaign({ secondFreeze: G2 }))).toBe(G2);
    expect(calibrationFreeze(campaign({}))).toBe(G1);
  });

  it("is missing for a campaign without a freeze", () => {
    const { criteriaFreeze: _, ...rest } = campaign({});
    expect(calibrationFreeze(rest)).toBeUndefined();
  });
});

describe("the Git facts of the calibration runs of a campaign, on a throwaway repository", () => {
  const root = mkdtempSync(join(tmpdir(), "framing-calibration-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (date: string, ...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } }).trim();
  const commit = (path: string, date: string) => {
    writeFileSync(join(root, path), path);
    git(date, "add", "-A");
    git(date, "commit", "-q", "-m", path);
    return git(date, "rev-parse", "HEAD");
  };
  git("2026-12-01T00:00:00Z", "init", "-q");
  const g1 = commit("g1", "2026-12-01T10:00:00Z");
  const g2 = commit("g2", "2026-12-20T10:00:00Z");
  const bench = commit("bench", "2026-12-28T10:00:00Z");

  it("date the anchor by G2 for a campaign with a second freeze, by G1 for the AS-IS campaign", () => {
    expect(Date.parse(campaignCalibrationFacts(root, campaign({ criteriaFreeze: g1, secondFreeze: g2, benchCommit: bench }))!.frozenAt)).toBe(Date.parse("2026-12-20T10:00:00Z"));
    expect(Date.parse(campaignCalibrationFacts(root, campaign({ criteriaFreeze: g1, benchCommit: bench }))!.frozenAt)).toBe(Date.parse("2026-12-01T10:00:00Z"));
  });

  it("are missing for a campaign without a freeze", () => {
    const { criteriaFreeze: _, ...rest } = campaign({ benchCommit: bench });
    expect(campaignCalibrationFacts(root, rest)).toBeUndefined();
  });
});
