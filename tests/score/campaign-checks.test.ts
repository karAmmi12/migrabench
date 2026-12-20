// Contrôles de campagne indépendants du verdict de l'hypothèse (#250, revue
// de conception validée par Karim le 04/12, points A1 à A4 et C2). Ils
// tournent sur une campagne sans configuration avec cadrage, où le verdict
// est refusé avant checkComparable : c'est le constat de l'issue.
//
// Les conditions de lancement viennent du vrai relevé du run de contrôle
// 20261204T134901Z (container.memoryBytes 6162665472, pidsLimit 4096), et
// de la VM relevée le 04/12 (MemTotal 8216887296, Docker Desktop 4.55.0).
import { describe, expect, it } from "vitest";
import { type CampaignRuns, campaignRuns, checkCampaignRuns } from "../../score/campaign-checks.ts";
import { checkConfiguration, measuredPath } from "../../score/configuration.ts";
import { KIT_CAMPAIGN_FORMAT, type KitCampaign } from "../../score/kit-campaign.ts";
import { agentRunText, configurationFile, DOCKER_VM_OF_04_12, INTERRUPTED_JOURNAL, interruptionFolder, interruptionPath, TRIAL_JOURNAL, tree } from "./agent-records.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const DESKTOP = DOCKER_VM_OF_04_12.desktop;
const CONDITIONS = { memoryBytes: 6162665472, pidsLimit: 4096, docker: { ...DOCKER_VM_OF_04_12 } };
const runOf = (dir: string, name: string) => `candidates/${dir}/${name}`;

// Trois configurations sans cadrage, N = 2 chacune.
function campaign(edit: (runs: CampaignRuns) => void = () => {}): CampaignRuns {
  const configuration = (id: string) => ({
    id,
    n: 2,
    framed: id.endsWith("-with-framing"),
    owned: [runOf(id, "run-01"), runOf(id, "run-02")],
    launches: [runOf(id, "run-01"), runOf(id, "run-02")].map((path) => ({ path, conditions: structuredClone(CONDITIONS) })),
  });
  const runs: CampaignRuns = {
    // L'ordre de la phase D n'est pas lu par les contrôles de campagne (G6 de #237).
    kit: { format: KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n: 2, dockerVm: { memoryBytes: 8216887296, desktop: DESKTOP }, phaseD: [] },
    configurations: ["claude-code-without-framing", "codex-without-framing", "antigravity-without-framing"].map(configuration),
    candidateFolders: ["claude-code-without-framing", "codex-without-framing", "antigravity-without-framing"].flatMap((id) => [runOf(id, "run-01"), runOf(id, "run-02")]),
    interruptionConfigurations: ["claude-code-without-framing"],
    corrections: () => [],
  };
  edit(runs);
  return runs;
}

describe("the checks of a campaign, whatever the verdict of the hypothesis (#250)", () => {
  it("accepts a campaign with no framed configuration", () => {
    expect(() => checkCampaignRuns(campaign())).not.toThrow();
  });

  it("refuses configurations with different N (A2)", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          (runs.configurations[1] as CampaignRuns["configurations"][number]).n = 1;
        }),
      ),
    ).toThrow("Configuration codex-without-framing has N = 1, where the kit fixes N = 2");
  });

  it("refuses configurations whose common N is not the N of the kit: an unfinished campaign (A2)", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          runs.kit.n = 3;
        }),
      ),
    ).toThrow("Configuration claude-code-without-framing has N = 2, where the kit fixes N = 3");
  });

  it("refuses a run of candidates/ in no configuration: a run taken out of its list (A3)", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          runs.candidateFolders.push(runOf("codex-without-framing", "run-03"));
        }),
      ),
    ).toThrow("Runs of candidates/ are in no configuration: candidates/codex-without-framing/run-03");
  });

  it("refuses records of results/interruptions/ of a configuration outside the campaign (A3)", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          runs.interruptionConfigurations.push("gemini-without-framing");
        }),
      ),
    ).toThrow("results/interruptions/gemini-without-framing/ is of no configuration of the campaign");
  });

  it("refuses a run in two configurations", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          (runs.configurations[1] as CampaignRuns["configurations"][number]).owned.push(runOf("claude-code-without-framing", "run-01"));
        }),
      ),
    ).toThrow("Runs belong to several configurations: candidates/claude-code-without-framing/run-01");
  });

  it("refuses a run corrected by a human, in N or substituted (A4)", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          runs.corrections = (candidate) => (candidate === runOf("codex-without-framing", "run-02") ? ["1a2b3c4"] : []);
        }),
      ),
    ).toThrow("Candidate candidates/codex-without-framing/run-02 has human corrections (1a2b3c4): a corrected candidate is never in the profile of a tool");
  });

  it("refuses a launch whose container limits or Docker VM differ from the kit (C2)", () => {
    const edited = (edit: (conditions: typeof CONDITIONS) => void) =>
      campaign((runs) => {
        edit((runs.configurations[2] as CampaignRuns["configurations"][number]).launches[1]?.conditions as typeof CONDITIONS);
      });
    const launch = runOf("antigravity-without-framing", "run-02");
    expect(() => checkCampaignRuns(edited((conditions) => void (conditions.memoryBytes = 4294967296)))).toThrow(`Launch ${launch} ran with a memory limit of 4294967296 bytes, where the kit gives 6162665472`);
    expect(() => checkCampaignRuns(edited((conditions) => void (conditions.pidsLimit = 0)))).toThrow(`Launch ${launch} ran with a limit of 0 processes, where the bench sets 4096`);
    expect(() => checkCampaignRuns(edited((conditions) => void (conditions.docker.vmMemoryBytes = 8212692992)))).toThrow(`Launch ${launch} ran on a Docker VM of 8212692992 bytes, where the kit fixes 8216887296`);
  });

  it("refuses a launch whose record does not cite its conditions: the check would examine nothing", () => {
    expect(() =>
      checkCampaignRuns(
        campaign((runs) => {
          const launches = (runs.configurations[0] as CampaignRuns["configurations"][number]).launches;
          launches[0] = { path: runOf("claude-code-without-framing", "run-01") };
        }),
      ),
    ).toThrow("Launch candidates/claude-code-without-framing/run-01 does not cite the limits of its container and its Docker VM");
  });
});

// Des relevés aux entrées : les vrais relevés de #234, la VM ajoutée.
describe("the inputs of the checks, read in the records of a configuration", () => {
  const campaign = campaign25755f0();
  const ID = "claude-code-without-framing";
  const DIRECTORY = `candidates/${ID}`;
  const run = (n: number) => `${DIRECTORY}/run-0${n}`;
  const measured = (n: number) => {
    const input = asRun(campaign.references[n] as Input, measuredPath(run(n)), `20261204T00000${n}Z-25755f0-candidates-${ID}-run-0${n}`, MIGRATED);
    return { path: `results/counted/${input.measure.measureId}`, input };
  };
  const configure = (docker: typeof DOCKER_VM_OF_04_12 | undefined) => {
    const stops = ["run-03", "run-04"].map((name, index) =>
      interruptionFolder(ID, { name, stoppedAt: `2026-12-1${index}T09:00:00Z`, journal: INTERRUPTED_JOURNAL, ...(docker === undefined ? {} : { overrides: { docker } }) }),
    );
    return checkConfiguration(
      configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs: [run(1), run(2)], interruptions: stops.map(({ path }) => path) }),
      { path: CAMPAIGN_25755F0, campaign },
      [...versionedMeasures(), measured(1), measured(2)],
      tree(ID, [run(1), run(2)], {
        provenance: Object.fromEntries([run(1), run(2)].map((candidate) => [candidate, { journal: TRIAL_JOURNAL, agentRun: agentRunText(ID, candidate, docker === undefined ? {} : { docker }) }])),
        interruptions: stops,
      }),
    );
  };
  const facts = { candidateFolders: [run(1), run(2)], interruptionConfigurations: [ID], corrections: () => [] };
  const kit = (n: number): KitCampaign => ({ format: KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n, dockerVm: { memoryBytes: 8216887296, desktop: DOCKER_VM_OF_04_12.desktop }, phaseD: [] });

  it("counts the stops in N and reads the conditions of every launch of the budget", () => {
    const runs = campaignRuns(kit(3), [configure(DOCKER_VM_OF_04_12)], facts);
    expect(runs.configurations).toEqual([
      {
        id: ID,
        framed: false,
        n: 3,
        owned: [run(1), run(2)],
        launches: [run(1), run(2), interruptionPath(ID, "run-03"), interruptionPath(ID, "run-04")].map((path) => ({ path, conditions: CONDITIONS })),
      },
    ]);
    expect(() => checkCampaignRuns(runs)).not.toThrow();
  });

  it("refuses the real records of #234, which do not cite the Docker VM", () => {
    expect(() => checkCampaignRuns(campaignRuns(kit(3), [configure(undefined)], facts))).toThrow(`Launch ${run(1)} does not cite the limits of its container and its Docker VM`);
  });
});
