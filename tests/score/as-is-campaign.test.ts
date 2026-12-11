// La campagne AS-IS versionnée (#239), contre les critères du ticket : l'ordre
// du kit, le commit unique, les deux bases du même jour, et les exécutions
// d'étalonnage depuis le gel. Le score contrôle déjà le reste
// (tests/score/versioned-campaign.test.ts, tests/report/report.test.ts) ; il ne
// lit ni le journal du lanceur ni les notes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { launchPlan, type Journal } from "../../scripts/phase-d-launches.ts";
import type { CalibrationSnapshot } from "../../score/calibration-runs.ts";
import type { CampaignFile } from "../../score/campaign-file.ts";
import type { ConfigurationFile } from "../../score/configuration.ts";
import type { KitCampaign } from "../../score/kit-campaign.ts";
import { ROOT } from "../../shared/root.ts";
import { versionedMeasures } from "./score-variants.ts";
import { fileAt } from "./versioned-legacy-audits.ts";

const CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";
const json = <T>(path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")) as T;
const campaign = json<CampaignFile & { notes: { runsWithoutCalibration: { runNumbers: number[] }; launchQueue: { journal: { file: string } } } }>(CAMPAIGN);
const journal = json<Journal>(campaign.notes.launchQueue.journal.file);
const configurations = ["claude-code-without-framing", "antigravity-cli-without-framing"].map((id) => json<ConfigurationFile>(`results/configurations/${id}.json`));
const measures = versionedMeasures().filter(({ input: { measure } }) => measure.environment["benchCommit"] === campaign.benchCommit);
const ofRun = (runId: number | null) => measures.filter(({ path }) => path.includes(`-ci${runId}.`));

describe("the AS-IS campaign", () => {
  it("launched the fifteen measures in the order of the kit, at least 65 s apart", () => {
    const plan = launchPlan(json<KitCampaign>("prompts/as-is/campaign.json"), new Map(configurations.map(({ id, runs }) => [id, runs])));
    expect(journal.launches.map(({ rank, launch, candidate }) => ({ rank, launch, candidate }))).toEqual(plan);
    const dispatched = journal.launches.map(({ dispatchedAt }) => Date.parse(dispatchedAt));
    for (const [index, at] of dispatched.slice(1).entries()) expect(at - (dispatched[index] as number)).toBeGreaterThanOrEqual(65_000);
  });

  it("has one counted measure per launch, of its candidate, at the bench commit, and none else", () => {
    expect(journal.benchCommit).toBe(campaign.benchCommit);
    expect(measures).toHaveLength(journal.launches.length);
    for (const { candidate, databaseId, headSha } of journal.launches) {
      expect(headSha).toBe(campaign.benchCommit);
      expect(ofRun(databaseId).map(({ input: { measure } }) => [measure.counted, measure.candidate.path])).toEqual([[true, candidate === "" ? "fixtures/reference-candidate" : candidate]]);
    }
  });

  it("cites its five references in the order of their launches, and no relaunch", () => {
    expect(campaign.references).toEqual(journal.launches.filter(({ candidate }) => candidate === "").map(({ databaseId }) => ofRun(databaseId)[0]?.path));
    expect(campaign.remeasured).toEqual([]);
    expect(journal.launches.every(({ attempts }) => attempts.length === 1)).toBe(true);
  });

  it("names every run since the freeze, without a gap: calibrated, or noted as having calibrated nothing", () => {
    const { runs } = json<CalibrationSnapshot>(campaign.calibrationRuns?.snapshot.file ?? "");
    const [anchor, ...since] = runs.map(({ run_number }) => run_number);
    const named = [...(campaign.calibrationRuns?.attempts ?? []).map(({ runNumber }) => runNumber), ...campaign.notes.runsWithoutCalibration.runNumbers].toSorted((a, b) => a - b);
    expect(named).toEqual(since);
    expect(since).toEqual(since.map((_, index) => (anchor as number) + index + 1));
  });

  it("was measured on two advisory databases of the same day", () => {
    const [npm, maven] = ["gates/tools/osv/db.json", "score/maven/db.json"].map((path) => JSON.parse(fileAt(campaign.benchCommit, path).toString("utf8")) as { release: string; date: string });
    expect(npm?.release.replace("osv-npm-", "")).toBe(maven?.release.replace("osv-maven-", ""));
    expect(npm?.date.slice(0, 10)).toBe(maven?.date.slice(0, 10));
  });
});
