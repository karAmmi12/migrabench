// La campagne versionnée (results/campaigns/) contre les mesures comptées
// versionnées (results/counted/), #200. Ce ne sont pas des copies : ce sont
// les mesures elles-mêmes, dont la provenance (exécution de CI, commit, job
// `measures` réussi) est contrôlée à l'ajout par « Provenance des mesures
// comptées » (#97) et citée dans results/campaigns/.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { campaignReadings, LIGHTHOUSE_METRICS } from "../../score/campaign.ts";
import { type AuditLine, compareToReference } from "../../score/profile.ts";
import { SNAPSHOT_SUFFIX } from "../../score/calibration-runs.ts";
import { calibrationFacts } from "../../score/calibration-runs-git.ts";
import { type CampaignFile, type CampaignInputs, checkCampaign } from "../../score/campaign-file.ts";
import { legacyPomAt, versionedLegacyAudits } from "./versioned-legacy-audits.ts";
import { versionedMeasures } from "./score-variants.ts";

const CAMPAIGNS = "results/campaigns";

// La mesure du legacy se rapproche du pom.xml du commit de la campagne.
const legacyOf = (file: CampaignFile) => ({ legacy: { audits: versionedLegacyAudits(), legacyPomSha256: legacyPomAt(file.benchCommit) } });

// À côté d'une campagne : son relevé d'exécutions (#249) et le journal du
// lanceur (#239), qui n'en sont pas.
const campaignFiles = readdirSync(join(ROOT, CAMPAIGNS)).filter((name) => name.endsWith(".json") && !name.endsWith(SNAPSHOT_SUFFIX) && !name.endsWith(".launches.json"));

// Le relevé des exécutions d'étalonnage d'une campagne `campaign/2`.
function calibrationRunsOf(campaignPath: string, file: CampaignFile): Pick<CampaignInputs, "calibrationRuns"> {
  const path = file.calibrationRuns?.snapshot.file;
  if (path === undefined || file.criteriaFreeze === undefined) return {};
  const text = (name: string) => readFileSync(join(ROOT, name), "utf8");
  return { calibrationRuns: { campaignPath, snapshot: { path, text: text(path) }, calibrationText: text(file.calibration.file), facts: calibrationFacts(ROOT, { freeze: file.criteriaFreeze, benchCommit: file.benchCommit }) } };
}

describe("the versioned campaigns", () => {
  it("exist", () => {
    expect(campaignFiles.length).toBeGreaterThan(0);
  });

  it.each(campaignFiles)("%s holds against the versioned counted measures", (name) => {
    const file = JSON.parse(readFileSync(join(ROOT, CAMPAIGNS, name), "utf8")) as CampaignFile;
    const campaign = checkCampaign(file, versionedMeasures(), { ...legacyOf(file), ...calibrationRunsOf(`${CAMPAIGNS}/${name}`, file) });

    // Lighthouse a un intervalle pour chaque métrique comparée.
    for (const metric of Object.keys(LIGHTHOUSE_METRICS)) {
      expect(campaign.readings.noisy.some(({ gate, key }) => gate === "lighthouse" && key === metric)).toBe(true);
    }
  });
});

// La campagne de #200 : cinq mesures comptées au commit 25755f0, exécutions
// 47001873716, 47002032782, 47002185559, 47002337751 et 47002499541.
describe("the reference campaign of #200, on its real measures", () => {
  const file = JSON.parse(readFileSync(join(ROOT, CAMPAIGNS, "20261203-25755f0-reference.json"), "utf8")) as CampaignFile;
  const campaign = checkCampaign(file, versionedMeasures(), legacyOf(file));
  const key = ({ gate, name, key: value }: { gate: string; name: string; key: string }) => `${gate} ${name} ${value}`;

  it("moves the readings that vary into the noisy category, without any declaration", () => {
    // Sans porte bruitée par déclaration, seule la variation décide.
    const readings = campaignReadings(campaign.references, new Set());

    expect(readings.noisy.map(key)).toEqual([
      "lighthouse performance pass1.lcp",
      "lighthouse performance pass1.speedIndex",
      "lighthouse performance pass2.lcp",
      "lighthouse performance pass2.speedIndex",
      "lighthouse performance pass3.lcp",
      "lighthouse performance pass3.speedIndex",
      "lighthouse performance lcp",
      "lighthouse performance speedIndex",
    ]);
    expect(readings.noisy.find(({ key: value }) => value === "lcp")).toMatchObject({ values: [168.64055, 168.01385, 170.41245, 168.6496, 169.21435], interval: { min: 168.01385, max: 170.41245 } });
    // Lighthouse qui ne varie pas (score, tbt, cls) serait déterministe.
    expect(readings.deterministic.map(key)).toContain("lighthouse performance score");
  });

  it("keeps every other reading deterministic, and Lighthouse noisy by declaration", () => {
    expect(campaign.readings.noisy.filter(({ gate }) => gate !== "lighthouse")).toEqual([]);
    expect(campaign.readings.noisy.find(({ key: value }) => value === "score")).toMatchObject({ interval: { min: 1, max: 1 } });
    expect(campaign.readings.deterministic.length).toBeGreaterThan(0);
    expect(campaign.readings.notEvaluable).toEqual([]);
  });

  it("has no unstable reference: the legacy against its campaign is equal wherever a reference exists", () => {
    const comparison = compareToReference(campaign.references[0]!, campaign.references);
    const lines = Object.values(comparison.criteria).flatMap(({ results }) => results);

    expect(lines.filter(({ comparison: outcome }) => outcome === "reference-unstable")).toEqual([]);
    expect(lines.flatMap((line) => ("couples" in line ? line.couples.unstable : []))).toEqual([]);
    expect(Object.values(comparison.criteria).map(({ state }) => state).filter((state) => state !== "no-reference" && state !== "equal")).toEqual([]);
    expect(comparison.introducedDefects).toEqual([]);
  });
});

// La campagne de #200 cite la mesure Maven du legacy (#201). Ses cinq
// références, le relais, n'ont aucune dépendance : comparées à cette mesure,
// elles sont meilleures sur `audit/high`, égales ailleurs.
describe("the reference campaign with the legacy audit of #201", () => {
  const file = JSON.parse(readFileSync(join(ROOT, CAMPAIGNS, "20261203-25755f0-reference.json"), "utf8")) as CampaignFile;
  const campaign = checkCampaign(file, versionedMeasures(), legacyOf(file));

  it("holds the 7 high advisories of the legacy, and none elsewhere", () => {
    expect(campaign.legacyAudit?.counts).toEqual({ malicious: 0, critical: 0, high: 7, moderate: 0, low: 0, unknown: 0 });
  });

  it("compares the audit of the relay to it, with the mention of the two database dates", () => {
    const comparison = compareToReference(campaign.references[0]!, campaign.references, undefined, campaign.legacyAudit);
    const lines = comparison.criteria.security.results.filter((line): line is AuditLine => "audit" in line);

    expect(lines.map(({ name, comparison: outcome }) => `${name} ${outcome}`)).toEqual(["audit/malicious equal", "audit/critical equal", "audit/high better", "audit/moderate equal", "audit/low equal", "audit/unknown equal"]);
    expect(lines[0]?.audit.databaseDates).toBe("bases d'avis de dates différentes (npm : 2026-12-01, Maven : 2026-12-02)");
  });

  it("is refused without the indicator, while the two databases are not of the same day", () => {
    const strict: CampaignFile = { ...file };
    delete strict.differingAuditDatabaseDates;
    expect(() => checkCampaign(strict, versionedMeasures(), legacyOf(strict))).toThrow("npm : 2026-12-01, Maven : 2026-12-02");
  });
});
