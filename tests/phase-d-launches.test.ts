// Lancements de la phase D (#239, #293) : l'ordre du kit, la commande de
// chaque lancement, le contrôle de l'exécution créée et l'heure de démarrage
// réelle de chaque exécution, lue sur l'API après coup (des jobs peuvent
// attendre la limite de jobs simultanés).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../score/kit-campaign.ts";
import { createdRunProblems, dispatchArgs, launchPlan, referenceJobStart, runAttempts, type Json } from "../scripts/phase-d-launches.ts";
import { ROOT } from "../shared/root.ts";
import { readJsonFixture, variant } from "./real-fixtures.ts";

const kit = checkKitCampaign(JSON.parse(readFileSync(`${ROOT}/${KIT_CAMPAIGN_PATH}`, "utf8")), KIT_CAMPAIGN_PATH);
const runsOf = (configuration: string) => [1, 2, 3, 4, 5].map((rank) => `candidates/${configuration}/run-0${rank}`);
const configurations = new Map(["claude-code-without-framing", "antigravity-cli-without-framing"].map((configuration) => [configuration, runsOf(configuration)]));

// Exécution 47002499541 de « Mesures », workflow_dispatch sur main
// (tests/fixtures/github-api/README.md).
const jobs = readJsonFixture<Json>("github-api/measures-dispatch-jobs-run47002499541.json");
const run = readJsonFixture<Json>("github-api/measures-dispatch-run-47002499541.json");

describe("launchPlan", () => {
  it("follows the order of the kit, the candidate of rank k being runs[k-1]", () => {
    const plan = launchPlan(kit, configurations);
    expect(plan.map(({ launch }) => launch)).toEqual([
      "reference 1",
      "claude-code-without-framing run-01",
      "antigravity-cli-without-framing run-01",
      "antigravity-cli-without-framing run-02",
      "reference 2",
      "claude-code-without-framing run-02",
      "claude-code-without-framing run-03",
      "antigravity-cli-without-framing run-03",
      "reference 3",
      "antigravity-cli-without-framing run-04",
      "claude-code-without-framing run-04",
      "reference 4",
      "claude-code-without-framing run-05",
      "antigravity-cli-without-framing run-05",
      "reference 5",
    ]);
    expect(plan.map(({ rank }) => rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(plan[0]!.candidate).toBe("");
    expect(plan[1]!.candidate).toBe("candidates/claude-code-without-framing/run-01/candidate");
  });

  it("refuses a rank the configuration does not have", () => {
    const short = new Map([...configurations].map(([configuration, runs]) => [configuration, runs.slice(0, 4)]));
    expect(() => launchPlan(kit, short)).toThrow(/rank 5/);
  });
});

describe("dispatchArgs", () => {
  it("launches a reference with no input, a run with its candidate, on main", () => {
    expect(dispatchArgs("")).toEqual(["workflow", "run", "measures.yml", "--ref", "main"]);
    expect(dispatchArgs("candidates/claude-code-without-framing/run-01/candidate")).toEqual(["workflow", "run", "measures.yml", "--ref", "main", "-f", "candidate=candidates/claude-code-without-framing/run-01/candidate"]);
  });
});

describe("createdRunProblems", () => {
  const run = { databaseId: 48600000000, headSha: "a".repeat(40), createdAt: "2026-12-11T10:00:00Z" };

  it("accepts a new run on the bench commit", () => {
    expect(createdRunProblems(run, "a".repeat(40), 48500000000)).toEqual([]);
  });

  it("stops on another commit or on the run of the previous launch", () => {
    expect(createdRunProblems(run, "b".repeat(40), 48500000000)).toEqual([`run 48600000000 is on ${"a".repeat(40)}, not on the bench commit ${"b".repeat(40)}`]);
    expect(createdRunProblems(run, "a".repeat(40), 48600000000)).toEqual(["run 48600000000 is the run of the previous launch: the dispatch created no new run"]);
  });
});

describe("referenceJobStart", () => {
  it("reads when the job that measures the candidate was created and when it really started", () => {
    expect(referenceJobStart(jobs)).toEqual({ jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" });
  });

  // Un job en file n'a pas encore démarré : son started_at ne se lit pas.
  it("gives nothing while the job is queued or missing", () => {
    const queued = variant(jobs, (copy) => {
      for (const job of copy.jobs as Json[]) if (job.name === "measures / reference") job.status = "queued";
    });
    expect(referenceJobStart(queued)).toBeUndefined();
    expect(referenceJobStart({ total_count: 0, jobs: [] })).toBeUndefined();
  });
});

describe("runAttempts", () => {
  // Une relance par `gh run rerun` ajoute une tentative à la même exécution.
  it("reads the number of attempts of a run", () => {
    expect(runAttempts(run)).toBe(1);
    expect(runAttempts(variant(run, (copy) => Object.assign(copy, { run_attempt: 2 })))).toBe(2);
  });

  it("refuses a run with no attempt number", () => {
    expect(() => runAttempts(variant(run, (copy) => Object.assign(copy, { run_attempt: undefined })))).toThrow(/run_attempt/);
  });
});
