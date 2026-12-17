// Une configuration dans deux campagnes, les runs d'une autre campagne, et
// Docker Desktop (spec 07, « Configurations et campagne » ; revue de
// conception de #310, points 1, 2 et 9, validée par Karim le 16/12, le point 2
// en deux temps).
//
// Fixtures : la campagne 20261203-25755f0 et ses vraies mesures présentées
// comme runs (score-variants.ts), les relevés de tests/score/agent-records.ts
// et les conditions du vrai relevé du run de contrôle 20261204T134901Z.
import { describe, expect, it } from "vitest";
import type { CampaignFile, VersionedMeasure } from "../../score/campaign-file.ts";
import { checkCampaignConfigurations } from "../../score/campaign-file.ts";
import { type CampaignRuns, checkCampaignRuns, type OtherConfiguration, othersOwning } from "../../score/campaign-checks.ts";
import { checkConfiguration, configurationPath, measuredPath } from "../../score/configuration.ts";
import { FRAMING_KIT_CAMPAIGN_FORMAT, KIT_CAMPAIGN_FORMAT } from "../../score/kit-campaign.ts";
import { configurationFile, DOCKER_VM_OF_04_12, tree } from "./agent-records.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const LATER = "results/campaigns/20261230-0000000-framing.json";
const ID = "claude-code-without-framing";
const DIRECTORY = `candidates/${ID}`;
const run = (n: number) => `${DIRECTORY}/run-${n}`;

describe("a configuration in two campaigns (point 1)", () => {
  const base = campaign25755f0();
  const later = (configurations: string[] | undefined) => ({ ...base, file: { ...base.file, ...(configurations === undefined ? {} : { configurations }) } });
  const measured = (n: number): VersionedMeasure => {
    const input = asRun(base.references[n % 5] as Input, measuredPath(run(n)), `20261204T00000${n}Z-25755f0-candidates-${ID}-run-${n}`, MIGRATED);
    return { path: `results/counted/${input.measure.measureId}`, input };
  };
  // La configuration nomme sa première campagne, l'AS-IS, et ne change pas.
  const file = configurationFile(ID, DIRECTORY, "results/campaigns/20261211-fcd6236-as-is.json", { runs: [run(1)] });
  const check = (campaign: ReturnType<typeof later>) => checkConfiguration(file, { path: LATER, campaign }, [...versionedMeasures(), measured(1)], tree(ID, [run(1)]));

  it("is accepted by a later campaign that lists it", () => {
    expect(configurationPath(ID)).toBe(`results/configurations/${ID}.json`);
    const checked = check(later([configurationPath(ID)]));
    expect(checked.campaignPath).toBe(LATER);
    expect(checked.file.campaign).toBe(LATER);
  });

  it("is refused by a campaign that neither it names nor lists it (witness)", () => {
    expect(() => check(later(undefined))).toThrow(`The configuration names campaign results/campaigns/20261211-fcd6236-as-is.json, where ${LATER} is given, which does not list it`);
    expect(() => check(later(["results/configurations/other.json"]))).toThrow("which does not list it");
  });
});

describe("the configurations a campaign with a second freeze lists (point 1)", () => {
  const file = { secondFreeze: "1".repeat(40), configurations: ["results/configurations/a.json", "results/configurations/b.json"] } as Pick<CampaignFile, "secondFreeze" | "configurations">;

  it("are exactly the configurations given", () => {
    expect(() => checkCampaignConfigurations(file, ["results/configurations/b.json", "results/configurations/a.json"])).not.toThrow();
  });

  it("refuses a configuration more or less (witnesses)", () => {
    expect(() => checkCampaignConfigurations(file, ["results/configurations/a.json"])).toThrow("The campaign lists the configurations results/configurations/a.json, results/configurations/b.json, where results/configurations/a.json are given");
    expect(() => checkCampaignConfigurations(file, ["results/configurations/a.json", "results/configurations/b.json", "results/configurations/c.json"])).toThrow("The campaign lists the configurations");
    expect(() => checkCampaignConfigurations({ secondFreeze: "1".repeat(40) }, ["results/configurations/a.json"])).toThrow("The campaign lists the configurations none");
  });

  it("are not listed by a campaign without a second freeze, which keeps the field campaign of its configurations", () => {
    expect(() => checkCampaignConfigurations({}, ["results/configurations/a.json"])).not.toThrow();
    expect(() => checkCampaignConfigurations({ configurations: ["results/configurations/a.json"] }, ["results/configurations/a.json"])).toThrow("A campaign without a second freeze lists no configuration");
  });
});

// Point 2, en deux temps : avant le fichier de la nouvelle campagne, un
// identifiant cadré de score/hypothesis.json ; ensuite, la liste de cette
// campagne et une déclaration antérieure à son G2.
describe("the configurations of another campaign, seen from a campaign (point 2)", () => {
  const FRAMED_IDS = ["claude-code-with-framing", "antigravity-cli-with-framing"];
  const G2 = "c040";
  const isAncestor = (a: string, b: string) => Number(a.slice(1)) <= Number(b.slice(1));
  const other = (id: string, declarationCommit = "c030"): OtherConfiguration => ({ id, path: configurationPath(id), framed: true, owned: [`candidates/${id}/run-01`], declarationCommit });
  const laterCampaign = (configurations: string[]) => ({ path: LATER, file: { secondFreeze: G2, configurations } });

  it("before the later campaign file: own runs if the configuration has a framed identifier of the declaration", () => {
    expect(othersOwning([other("claude-code-with-framing")], { framedIds: FRAMED_IDS, later: [], isAncestor })).toEqual([other("claude-code-with-framing")]);
  });

  it("before the later campaign file: own nothing with another identifier (witness)", () => {
    expect(() => othersOwning([other("codex-cli-with-framing")], { framedIds: FRAMED_IDS, later: [], isAncestor })).toThrow("Configuration codex-cli-with-framing is of no versioned campaign and is not a framed configuration of score/hypothesis.json: its runs are in no configuration of the campaign");
  });

  it("with the later campaign file: own runs if it lists the configuration, declared before its second freeze", () => {
    expect(othersOwning([other("claude-code-with-framing")], { framedIds: FRAMED_IDS, later: [laterCampaign([configurationPath("claude-code-with-framing")])], isAncestor })).toHaveLength(1);
  });

  it("with the later campaign file: own nothing if it does not list the configuration, or if the declaration follows G2 (witnesses)", () => {
    expect(() => othersOwning([other("claude-code-with-framing")], { framedIds: FRAMED_IDS, later: [laterCampaign([])], isAncestor })).toThrow(`Configuration claude-code-with-framing is in no campaign that follows this one (${LATER})`);
    expect(() => othersOwning([other("claude-code-with-framing", "c050")], { framedIds: FRAMED_IDS, later: [laterCampaign([configurationPath("claude-code-with-framing")])], isAncestor })).toThrow(`The declaration of configuration claude-code-with-framing, in c050, does not precede the second freeze ${G2} of ${LATER}`);
  });
});

describe("the runs and records of the campaign, with other configurations (point 2)", () => {
  const CONDITIONS = { memoryBytes: 6162665472, pidsLimit: 4096, docker: { ...DOCKER_VM_OF_04_12 } };
  const runs = (edit: (value: CampaignRuns) => void = () => {}): CampaignRuns => {
    const value: CampaignRuns = {
      kit: { format: KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n: 1, dockerVm: { memoryBytes: 8216887296, desktop: DOCKER_VM_OF_04_12.desktop }, phaseD: [] },
      configurations: [{ id: ID, framed: false, n: 1, owned: [`${DIRECTORY}/run-01`], launches: [{ path: `${DIRECTORY}/run-01`, conditions: structuredClone(CONDITIONS) }] }],
      candidateFolders: [`${DIRECTORY}/run-01`, "candidates/claude-code-with-framing/run-01"],
      interruptionConfigurations: ["claude-code-with-framing"],
      conditionsConfigurations: ["claude-code-with-framing"],
      others: [{ id: "claude-code-with-framing", path: configurationPath("claude-code-with-framing"), framed: true, owned: ["candidates/claude-code-with-framing/run-01"], declarationCommit: "c030" }],
      corrections: () => [],
    };
    edit(value);
    return value;
  };

  it("does not take the runs, records and readings of an admitted other configuration for orphans", () => {
    expect(() => checkCampaignRuns(runs())).not.toThrow();
  });

  it("still refuses a run that no configuration lists, and a record of no configuration (witnesses)", () => {
    expect(() => checkCampaignRuns(runs((value) => value.candidateFolders.push("candidates/stray/run-01")))).toThrow("Runs of candidates/ are in no configuration: candidates/stray/run-01");
    expect(() => checkCampaignRuns(runs((value) => (value.others = [])))).toThrow("Runs of candidates/ are in no configuration: candidates/claude-code-with-framing/run-01");
    expect(() => checkCampaignRuns(runs((value) => value.interruptionConfigurations.push("stray")))).toThrow("results/interruptions/stray/ is of no configuration of the campaign");
    expect(() => checkCampaignRuns(runs((value) => value.conditionsConfigurations!.push("stray")))).toThrow("results/conditions/stray/ is of no configuration of the campaign");
    // Un relevé de conditions est celui d'un lancement cadré (revue Gemini de #333).
    expect(() => checkCampaignRuns(runs((value) => value.conditionsConfigurations!.push("claude-code-without-framing")))).toThrow("results/conditions/claude-code-without-framing/ is of a configuration without framing: a reading of conditions is of a framed launch");
  });

  it("refuses a run owned by the campaign and by another configuration", () => {
    expect(() => checkCampaignRuns(runs((value) => value.others![0]!.owned.push(`${DIRECTORY}/run-01`)))).toThrow(`Runs belong to several configurations: ${DIRECTORY}/run-01`);
  });

  it("checks the version of Docker Desktop of every launch of a campaign with a framing kit, and leaves the AS-IS kit as it was (point 9)", () => {
    const framed = (desktop: string) =>
      runs((value) => {
        value.kit = { ...value.kit, format: FRAMING_KIT_CAMPAIGN_FORMAT, dockerVm: { ...value.kit.dockerVm, ncpu: 14 } };
        value.configurations[0]!.launches[0]!.conditions!.docker.desktop = desktop;
      });
    expect(() => checkCampaignRuns(framed(DOCKER_VM_OF_04_12.desktop))).not.toThrow();
    expect(() => checkCampaignRuns(framed("Docker Desktop 4.56.0 (214000)"))).toThrow(`Launch ${DIRECTORY}/run-01 ran on Docker Desktop 4.56.0 (214000), where the kit fixes ${DOCKER_VM_OF_04_12.desktop}`);
    expect(() =>
      checkCampaignRuns(
        runs((value) => {
          value.configurations[0]!.launches[0]!.conditions!.docker.desktop = "Docker Desktop 4.56.0 (214000)";
        }),
      ),
    ).not.toThrow();
  });
});
