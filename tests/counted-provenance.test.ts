// Provenance d'une mesure comptée (#97) : l'exécution de CI qu'elle cite existe,
// porte sur son commit, et son job de mesure a réussi. Les réponses de l'API
// sont des copies de vraies réponses (tests/fixtures/github-api/README.md) ;
// les cas négatifs en sont des variantes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type GithubApi,
  checkCountedProvenance,
  checkRunProvenance,
  ciRunProblems,
  countedDirectoriesIn,
  isNotFound,
  measureIdProblems,
  ProvenanceUnavailable,
  type RunEvidence,
} from "../scripts/counted-provenance.ts";
import { ROOT } from "../shared/root.ts";
import { readJsonFixture, variant } from "./real-fixtures.ts";

const REPOSITORY = "karAmmi12/migrabench";

// Mesure comptée réelle de l'exécution 45630451023 (job `measures` réussi) et
// celle de l'exécution 45624689673 (job `measures` en échec).
const SUCCESS = { dir: "20261125T140819Z-889e111-reference-candidate", run: "45630451023" };
const FAILED = { dir: "20261125T133422Z-52303ae-reference-candidate", run: "45624689673" };

type Json = Record<string, any>;

function measureOf(dir: string): Json {
  return JSON.parse(readFileSync(join(ROOT, "results/counted", dir, "measure.json"), "utf8")) as Json;
}

function evidence(run: string, measure: Json, change: (copy: { run: Json; jobs: Json }) => void = () => {}): RunEvidence {
  const copy = variant({ run: readJsonFixture<Json>(`github-api/counted-run-${run}.json`), jobs: readJsonFixture<Json>(`github-api/counted-jobs-run${run}.json`) }, change);
  return {
    repository: REPOSITORY,
    measureId: measure.measureId,
    benchCommit: measure.environment.benchCommit,
    ciRun: measure.environment.ciRun,
    run: copy.run,
    jobs: copy.jobs,
  };
}

describe("run provenance of a counted measure, on real API responses", () => {
  const measure = measureOf(SUCCESS.dir);

  it("passes the real counted measure whose measures job succeeded", () => {
    expect(checkRunProvenance(evidence(SUCCESS.run, measure))).toEqual([]);
  });

  it("fails a run whose measures job failed, although the measure itself is valid (real run 45624689673)", () => {
    const failed = measureOf(FAILED.dir);

    expect(checkRunProvenance(evidence(FAILED.run, failed))).toEqual([expect.stringContaining("job measures concluded \"failure\"")]);
  });

  it.each([
    ["another commit", (c: { run: Json }) => (c.run.head_sha = "0".repeat(40)), "head_sha"],
    ["another branch", (c: { run: Json }) => (c.run.head_branch = "feat/x"), "head_branch"],
    ["another event", (c: { run: Json }) => (c.run.event = "pull_request"), "event"],
    ["another workflow", (c: { run: Json }) => (c.run.path = ".github/workflows/tests.yml"), "path"],
    ["another repository", (c: { run: Json }) => (c.run.repository.full_name = "someone/else"), "repository"],
    ["a run not completed", (c: { run: Json }) => (c.run.status = "in_progress"), "status"],
    ["a run created after the measure", (c: { run: Json }) => (c.run.created_at = "2026-11-26T00:00:00Z"), "created_at"],
    ["a run updated before the measure", (c: { run: Json }) => (c.run.updated_at = "2026-11-25T14:00:00Z"), "updated_at"],
    ["a run with fewer attempts than cited", (c: { run: Json }) => (c.run.run_attempt = 0), "run_attempt"],
  ])("fails %s", (_, change, field) => {
    const problems = checkRunProvenance(evidence(SUCCESS.run, measure, change));

    expect(problems).toEqual([expect.stringContaining(field)]);
  });

  it("fails a run without any job named measures: a check that examined nothing is not passed", () => {
    const problems = checkRunProvenance(evidence(SUCCESS.run, measure, ({ jobs }) => (jobs.jobs = jobs.jobs.filter((job: Json) => job.name !== "measures"))));

    expect(problems).toEqual([expect.stringContaining("no job named measures")]);
  });

  it("reads the grouped jobs of the current workflow: the aggregate measures job decides", () => {
    const grouped = readJsonFixture<Json>("github-api/measures-groups-jobs-run46787032823.json");
    const jobs = (name: string) => grouped.jobs.find((job: Json) => job.name === name);

    expect(jobs("measures")?.conclusion).toBe("success");
    expect(jobs("measures / reference")?.conclusion).toBe("success");
  });
});

describe("offline check of the run cited by a counted measure", () => {
  const measure = measureOf(SUCCESS.dir);

  it("passes a measure that cites its run", () => {
    expect(ciRunProblems(measure)).toEqual([]);
  });

  it.each([
    ["no ciRun (a measure made outside CI)", (m: Json) => delete m.environment.ciRun],
    ["a runId that is not an identifier", (m: Json) => (m.environment.ciRun.runId = "latest")],
    ["an attempt below 1", (m: Json) => (m.environment.ciRun.attempt = 0)],
  ])("fails a measure with %s", (_, change) => {
    expect(ciRunProblems(variant(measure, change))).toEqual([expect.stringContaining("ciRun")]);
  });
});

describe("offline check of the measure identifier", () => {
  const measure = measureOf(SUCCESS.dir);

  it("passes a measure whose measureId is the name of its directory", () => {
    expect(measureIdProblems(measure, SUCCESS.dir)).toEqual([]);
  });

  it("fails a measure copied into a directory that is not its own", () => {
    expect(measureIdProblems(measure, FAILED.dir)).toEqual([expect.stringContaining("measureId")]);
  });

  // Une mesure de CI se nomme par son exécution (#217). Les mesures d'avant
  // #217 n'ont pas ce suffixe.
  const suffixed = (suffix: string) => variant(measure, (m: Json) => void ((m.measureId = `${SUCCESS.dir}${suffix}`), (m.environment.ciRun = { runId: SUCCESS.run, attempt: 1, rank: 1 })));

  it("passes a measureId that cites the CI run of the measure", () => {
    const suffix = `-ci${SUCCESS.run}.1-1`;
    expect(measureIdProblems(suffixed(suffix), `${SUCCESS.dir}${suffix}`)).toEqual([]);
  });

  it.each([`-ci${FAILED.run}.1-1`, `-ci${SUCCESS.run}.2-1`, `-ci${SUCCESS.run}.1-2`])("fails a measureId that cites another CI run than the measure (%s)", (suffix) => {
    expect(measureIdProblems(suffixed(suffix), `${SUCCESS.dir}${suffix}`)).toEqual([expect.stringContaining("environment.ciRun")]);
  });
});

describe("measure directories a pull request adds or modifies", () => {
  it("keeps one entry per directory under results/counted/, whatever the file", () => {
    expect(
      countedDirectoriesIn([
        "results/counted/A/measure.json",
        "results/counted/A/oracle.json",
        "results/counted/B/oracle.json",
        "results/calibration/x.json",
        "docs/x.md",
      ]),
    ).toEqual(["A", "B"]);
  });

  it("finds nothing when the pull request touches no counted measure", () => {
    expect(countedDirectoriesIn(["scripts/x.ts"])).toEqual([]);
  });
});

describe("check of the counted measures a pull request adds", () => {
  const measure = measureOf(SUCCESS.dir);
  const responses = (run: string): Record<string, unknown> => ({
    [`repos/${REPOSITORY}/actions/runs/${run}/attempts/1`]: readJsonFixture(`github-api/counted-run-${run}.json`),
    [`repos/${REPOSITORY}/actions/runs/${run}/attempts/1/jobs?per_page=100`]: readJsonFixture(`github-api/counted-jobs-run${run}.json`),
  });
  const apiOf = (known: Record<string, unknown>, calls: string[] = []): GithubApi => ({
    get: async (path) => {
      calls.push(path);
      return path in known ? { found: true, body: known[path] } : { found: false };
    },
  });
  const read = (dir: string) => (dir === SUCCESS.dir ? measure : undefined);

  it("asks the API twice for each directory, and passes a real one", async () => {
    const calls: string[] = [];

    expect(await checkCountedProvenance({ directories: [SUCCESS.dir], readMeasure: read, api: apiOf(responses(SUCCESS.run), calls), repository: REPOSITORY })).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it("makes no request when the pull request adds no counted measure", async () => {
    const calls: string[] = [];

    expect(await checkCountedProvenance({ directories: [], readMeasure: read, api: apiOf({}, calls), repository: REPOSITORY })).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("fails a run the API does not know, saying so", async () => {
    const problems = await checkCountedProvenance({ directories: [SUCCESS.dir], readMeasure: read, api: apiOf({}), repository: REPOSITORY });

    expect(problems).toEqual([expect.stringContaining("run 45630451023 does not exist")]);
  });

  it("fails a directory without measure.json: its provenance cannot be checked", async () => {
    const problems = await checkCountedProvenance({ directories: ["X"], readMeasure: read, api: apiOf({}), repository: REPOSITORY });

    expect(problems).toEqual([expect.stringContaining("measure.json is missing")]);
  });

  it("fails, never passes, when the API cannot be reached: the check is not evaluable", async () => {
    const unreachable: GithubApi = {
      get: async () => {
        throw new ProvenanceUnavailable("gh: could not resolve host");
      },
    };

    await expect(checkCountedProvenance({ directories: [SUCCESS.dir], readMeasure: read, api: unreachable, repository: REPOSITORY })).rejects.toThrow(ProvenanceUnavailable);
  });

  it("fails, never passes, when the repository is unknown", async () => {
    await expect(checkCountedProvenance({ directories: [SUCCESS.dir], readMeasure: read, api: apiOf({}), repository: undefined })).rejects.toThrow(ProvenanceUnavailable);
  });
});

describe("what gh api says when it fails", () => {
  // Sorties relevées le 2026-12-02 : un run inexistant (`gh api …/runs/1/attempts/1`)
  // et un jeton invalide (`GH_TOKEN=invalid`).
  it("tells an object that does not exist from an access failure", () => {
    expect(isNotFound("gh: Not Found (HTTP 404)\n")).toBe(true);
    expect(isNotFound("gh: Bad credentials (HTTP 401)\n")).toBe(false);
    expect(isNotFound("error connecting to api.github.com")).toBe(false);
  });
});

describe("the artifact of a counted run, before and after it expires", () => {
  // Relevés de la vraie route des artefacts de l'exécution 45624689673
  // (tests/fixtures/github-api/README.md) : la provenance n'en dépend pas.
  const before = readJsonFixture<Json>("github-api/counted-artifacts-run45624689673-before-expiry.json");
  const after = readJsonFixture<Json>("github-api/counted-artifacts-run45624689673-after-expiry.json");

  it("lists the artifact, not expired, before its expires_at", () => {
    expect(before.artifacts).toHaveLength(1);
    expect(before.artifacts[0].expired).toBe(false);
  });

  it("no longer lists it once expired, and the measure still names its run", () => {
    expect(after).toEqual({ total_count: 0, artifacts: [] });
    expect(ciRunProblems(measureOf(FAILED.dir))).toEqual([]);
  });
});
