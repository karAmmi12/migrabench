// `report/load.ts` de bout en bout sur une campagne cadrée (#316, revue de
// conception, partie C) : aucun test ne passait encore du dépôt au verdict
// avec un second gel, dix runs cadrés et vingt-cinq mesures. La campagne et
// ses champs changés sont dans tests/support/framed-campaign.ts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { loadReportInputs } from "../../report/load.ts";
import { hypothesisVerdict } from "../../score/hypothesis.ts";
import { runCountOf, toolProfile } from "../../score/tool-profile.ts";
import { framedCampaign, KIT_CAMPAIGN, REFUSED_READING, REHEARSAL } from "../support/framed-campaign.ts";
import { AS_IS_REPORT } from "../verdict/expected.ts";

const base = mkdtempSync(join(tmpdir(), "mb-framed-campaign-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const campaign = framedCampaign(join(base, "clone"));
afterEach(() => campaign.reset());
const load = () => loadReportInputs(campaign.root, campaign.report);
const EXEMPTED = "prompts/framing/exempted-measures.json";

describe("a framed campaign, from the repository to its verdict", { timeout: 120_000 }, () => {
  it("is accepted, with four configurations of five runs, and gives a verdict", () => {
    const { configurations, declaration } = load();
    const profiles = configurations.map(({ configuration }) => toolProfile(configuration));
    expect(profiles.map((profile) => [profile.configuration.id, runCountOf(profile)])).toEqual([
      ["claude-code-without-framing", 5],
      ["antigravity-cli-without-framing", 5],
      ["claude-code-with-framing", 5],
      ["antigravity-cli-with-framing", 5],
    ]);
    // Les runs cadrés ont les mesures des runs sans cadrage du même outil :
    // aucun écart de cadrage, les trois de décembre entre les outils.
    expect(hypothesisVerdict(declaration.hypothesis, profiles, declaration.facts).outcome).toBe("contradicted");
    for (const profile of profiles) expect(profile.header?.framingUsage?.length ?? 0).toBe(profile.configuration.framing === "with-framing" ? 5 : 0);
  });

  it("leaves the AS-IS campaign accepted beside it", () => {
    expect(loadReportInputs(campaign.root, AS_IS_REPORT).configurations).toHaveLength(2);
  });

  it("refuses the kit campaign changed after the second freeze, committed or not", () => {
    campaign.write(KIT_CAMPAIGN, { ...campaign.read(KIT_CAMPAIGN), ceilingMs: 7_200_000 });
    expect(load).toThrow(`${KIT_CAMPAIGN} differs from its version at the second freeze`);
    campaign.commit("another ceiling");
    expect(load).toThrow(`${KIT_CAMPAIGN} differs from its version at the second freeze`);
  });

  it("refuses the list of exempted measures changed after the second freeze", () => {
    const list = campaign.read(EXEMPTED);
    campaign.write(EXEMPTED, { ...list, measures: (list["measures"] as unknown[]).slice(1) });
    campaign.commit("one exempted measure less");
    expect(load).toThrow(`${EXEMPTED} differs from its version at the second freeze`);
  });

  it("refuses a refused reading of conditions rewritten after the commit that adds it", () => {
    const path = `${REFUSED_READING}/conditions.json`;
    campaign.write(path, { ...campaign.read(path), checkedAt: "2027-01-02T09:00:00.000Z" });
    const rewritten = campaign.commit("rewritten reading");
    expect(load).toThrow(`${REFUSED_READING} is rewritten in ${rewritten}`);
  });

  it("refuses a measure changed after the campaign lists it", () => {
    const { measures } = campaign.read(REHEARSAL) as { measures: { path: string }[] };
    const path = `${measures[3]!.path}/measure.json`;
    campaign.write(path, { ...campaign.read(path), marker: "changed" });
    campaign.commit("changed measure");
    expect(load).toThrow("with other files or digests than it has");
  });
});
