// La campagne versionnée (results/campaigns/) contre les mesures comptées
// versionnées (results/counted/), #200. Ce ne sont pas des copies : ce sont
// les mesures elles-mêmes, dont la provenance (exécution de CI, commit, job
// `measures` réussi) est contrôlée à l'ajout par « Provenance des mesures
// comptées » (#97) et citée dans results/campaigns/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { campaignReadings, LIGHTHOUSE_METRICS } from "../../score/campaign.ts";
import { compareToReference } from "../../score/profile.ts";
import { type CampaignFile, checkCampaign, type VersionedMeasure } from "../../score/campaign-file.ts";
import type { ScoreMeasure } from "../../score/input.ts";

const COUNTED = "results/counted";
const CAMPAIGNS = "results/campaigns";

function versionedMeasures(): VersionedMeasure[] {
  return readdirSync(join(ROOT, COUNTED)).map((directory) => {
    const path = `${COUNTED}/${directory}`;
    const measure = JSON.parse(readFileSync(join(ROOT, path, "measure.json"), "utf8")) as ScoreMeasure;
    const oracleFile = join(ROOT, path, "oracle.json");
    const oracle = existsSync(oracleFile) ? (JSON.parse(readFileSync(oracleFile, "utf8")) as JSONReport) : undefined;
    return { path, input: { measure, ...(oracle === undefined ? {} : { oracle }) } };
  });
}

const campaignFiles = readdirSync(join(ROOT, CAMPAIGNS)).filter((name) => name.endsWith(".json"));

describe("the versioned campaigns", () => {
  it("exist", () => {
    expect(campaignFiles.length).toBeGreaterThan(0);
  });

  it.each(campaignFiles)("%s holds against the versioned counted measures", (name) => {
    const file = JSON.parse(readFileSync(join(ROOT, CAMPAIGNS, name), "utf8")) as CampaignFile;
    const campaign = checkCampaign(file, versionedMeasures());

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
  const campaign = checkCampaign(file, versionedMeasures());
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
