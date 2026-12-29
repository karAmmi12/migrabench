// Lancements de la phase D (#239, #293) : l'ordre du kit, la commande de
// chaque lancement, le contrôle de l'exécution créée et l'heure de démarrage
// réelle de chaque exécution, lue sur l'API après coup (des jobs peuvent
// attendre la limite de jobs simultanés).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkKitCampaign, KIT_CAMPAIGN_PATH } from "../score/kit-campaign.ts";
import { type AttemptStart, attemptStart, createdRunProblems, dispatchArgs, type Journal, type JournalEntry, JOURNAL_FORMAT, launchPlan, launchStarts, resumePoint, runAttempts, type Json } from "../scripts/phase-d-launches.ts";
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
    expect(createdRunProblems(run, "a".repeat(40), 48600000000)).toEqual(["run 48600000000 is not newer than run 48600000000, the last one known: the dispatch created no new run"]);
  });

  // Relecture de Gemini de 3bd0b69, bloquant 1 : une exécution antérieure au
  // départ de `launch` n'est jamais celle d'un lancement.
  it("stops on a run older than the last one known, and accepts any run when none was known", () => {
    expect(createdRunProblems(run, "a".repeat(40), 48700000000)).toEqual(["run 48600000000 is not newer than run 48700000000, the last one known: the dispatch created no new run"]);
    expect(createdRunProblems(run, "a".repeat(40), null)).toEqual([]);
  });
});

// Relecture de Gemini de 3bd0b69, bloquant 1 : `beforeRunId`, la dernière
// exécution lancée à la main sur main avant le départ de `launch`.
describe("resumePoint", () => {
  const bench = "a".repeat(40);
  const created = (databaseId: number, createdAt: string) => ({ databaseId, headSha: bench, createdAt });
  const pending = { rank: 1, launch: "reference 1", candidate: "", dispatchedAt: "2026-12-11T10:00:00.000Z", databaseId: null, headSha: null, createdAt: null, attempts: [] };
  const journal = (beforeRunId: number | null, launches: JournalEntry[]): Journal => ({ format: JOURNAL_FORMAT, kit: { path: KIT_CAMPAIGN_PATH, digest: `sha256:${"0".repeat(64)}` }, benchCommit: bench, spacingMs: 65_000, beforeRunId, launches });

  it("never takes a run up to beforeRunId for the launch in progress", () => {
    const point = resumePoint(journal(100, [pending]), [created(100, "2026-12-11T09:59:40Z"), created(99, "2026-12-03T00:20:46Z")]);
    expect(point).toMatchObject({ ok: false, reason: expect.stringContaining("remove its entry (rank 1) from the journal") });
  });

  it("starts at rank 1 on an empty journal, past the runs up to beforeRunId", () => {
    expect(resumePoint(journal(100, []), [created(100, "2026-12-11T09:59:40Z"), created(99, "2026-12-03T00:20:46Z")])).toEqual({ ok: true, next: 0, lastId: 100 });
  });

  it("refuses a run after beforeRunId that is not in the journal", () => {
    expect(resumePoint(journal(100, []), [created(101, "2026-12-11T10:00:05Z"), created(100, "2026-12-11T09:59:40Z")])).toEqual({ ok: false, reason: "run 101 of measures.yml, dispatched on main, is not in the journal" });
  });

  it("resolves the launch in progress by the one run after beforeRunId", () => {
    expect(resumePoint(journal(100, [pending]), [created(101, "2026-12-11T10:00:05Z"), created(100, "2026-12-11T09:59:40Z")])).toEqual({ ok: true, resolved: { index: 0, run: created(101, "2026-12-11T10:00:05Z") }, next: 1, lastId: 101 });
  });
});

// Revue de Gemini de #296, point 4 : un job a tourné s'il a un runner
// (`runner_id`). Un job `skipped`, ou annulé avant de démarrer, a pourtant un
// `started_at` (réponses réelles, tests/fixtures/github-api/README.md).
const refused = readJsonFixture<Json>("github-api/measures-refused-jobs-run48571252443.json");
const cancelledEarly = readJsonFixture<Json>("github-api/measures-cancelled-jobs-run46682101192.json");
const withReferenceJob = (change: (job: Json) => void) =>
  variant(jobs, (copy) => {
    for (const job of copy.jobs as Json[]) if (job.name === "measures / reference") change(job);
  });

const takenOver = readJsonFixture<Json>("github-api/measures-groups-jobs-run48598397416-attempt2.json");

describe("attemptStart", () => {
  it("reads when the job that measures the candidate was created and when it really started", () => {
    expect(attemptStart(1, jobs)).toEqual({ attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" });
  });

  // Un job en file n'a pas encore démarré : rien ne s'écrit.
  it("is pending while the measuring job waits", () => {
    for (const status of ["queued", "waiting", "pending", "requested"]) {
      expect(attemptStart(1, withReferenceJob((job) => Object.assign(job, { status, conclusion: null, runner_id: null, runner_name: null })))).toBe("pending");
    }
  });

  it("is pending while changes still runs and the measuring job does not exist yet", () => {
    const running = variant(refused, (copy) => {
      copy.jobs = (copy.jobs as Json[]).filter(({ name }) => name === "changes").map((job) => ({ ...job, status: "in_progress", conclusion: null, completed_at: null }));
      copy.total_count = 1;
    });
    expect(attemptStart(1, running)).toBe("pending");
  });

  it("records an attempt that stopped in changes as an attempt without start", () => {
    expect(attemptStart(1, refused)).toEqual({ attempt: 1, jobCreatedAt: null, startedAt: null, note: "no measures / reference job: the attempt ended before the measure groups" });
  });

  it("does not count a skipped job, or one cancelled before it started, as started", () => {
    expect(attemptStart(2, withReferenceJob((job) => Object.assign(job, { conclusion: "skipped", runner_id: null, runner_name: null })))).toEqual({
      attempt: 2,
      jobCreatedAt: "2026-12-03T00:21:06Z",
      startedAt: null,
      note: "measures / reference never ran (skipped)",
    });
    const cancelled = variant(cancelledEarly, (copy) => {
      for (const job of copy.jobs as Json[]) if (job.name === "measures / ${{ matrix.group }}") job.name = "measures / reference";
    });
    expect(attemptStart(1, cancelled)).toEqual({ attempt: 1, jobCreatedAt: "2026-12-01T15:41:36Z", startedAt: null, note: "measures / reference never ran (cancelled)" });
  });

  it("does not take a null started_at for a start", () => {
    expect(attemptStart(1, withReferenceJob((job) => Object.assign(job, { started_at: null })))).toEqual({ attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: null, note: "measures / reference never ran (success)" });
  });

  // #297, point 1 : avec `gh run rerun --failed`, la tentative 2 de
  // l'exécution 48598397416 reprend le job de la tentative 1. Il porte la
  // création de la tentative 2 (17:20:23) et le démarrage de la tentative 1
  // (16:53:59) : jamais une attente négative.
  it("writes the start of the attempt where a job taken over really ran", () => {
    const first = attemptStart(1, readJsonFixture<Json>("github-api/measures-groups-jobs-run48598397416.json"));
    expect(first).toEqual({ attempt: 1, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z" });
    expect(attemptStart(2, takenOver, [first as AttemptStart])).toEqual({ attempt: 2, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z", note: "job taken over from attempt 1" });
  });

  it("finds the attempt where the job ran over a chain of reruns", () => {
    const first = { attempt: 1, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z" };
    const second = { attempt: 2, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z", note: "job taken over from attempt 1" };
    expect(attemptStart(3, takenOver, [first, second])).toEqual({ ...second, attempt: 3 });
  });

  // Revue de spec : un job repris sans `created_at` se reconnaît à son
  // démarrage, celui d'une tentative précédente.
  it("recognizes a job taken over that gives no created_at", () => {
    const first = { attempt: 1, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z" };
    const noCreation = variant(takenOver, (copy) => {
      for (const job of copy.jobs as Json[]) if (job.name === "measures / reference") job.created_at = null;
    });
    expect(attemptStart(2, noCreation, [first])).toEqual({ ...first, attempt: 2, note: "job taken over from attempt 1" });
  });

  it("never writes a start earlier than the job when no attempt holds it", () => {
    expect(attemptStart(2, takenOver, [])).toEqual({ attempt: 2, jobCreatedAt: "2026-12-10T17:20:23Z", startedAt: null, note: "measures / reference started at 2026-12-10T16:53:59Z, before it was created, and no earlier attempt started then" });
  });

  it("is pending while no job exists yet", () => {
    expect(attemptStart(1, variant(jobs, (copy) => Object.assign(copy, { total_count: 0, jobs: [] })))).toBe("pending");
  });

  // #297, point 3 : `changes` réussi, la matrice pas encore créée.
  it("is pending when changes succeeded before the measure groups were created", () => {
    const created = variant(jobs, (copy) => {
      copy.jobs = (copy.jobs as Json[]).filter(({ name }) => name === "changes");
      copy.total_count = 1;
    });
    expect(attemptStart(1, created)).toBe("pending");
  });

  it("refuses a page that does not hold every job", () => {
    expect(() => attemptStart(1, variant(jobs, (copy) => Object.assign(copy, { total_count: 101 })))).toThrow(/101 jobs, 8 read/);
  });
});

describe("launchStarts", () => {
  const started = { attempt: 2, jobCreatedAt: "2026-12-11T10:01:00Z", startedAt: "2026-12-11T10:05:00Z" };
  const stopped = { attempt: 1, jobCreatedAt: null, startedAt: null, note: "no measures / reference job: the attempt ended before the measure groups" };

  it("writes a first attempt that stopped in changes when the last one started", () => {
    expect(launchStarts([stopped, started])).toEqual({ ok: true, attempts: [stopped, started] });
  });

  it("refuses while an attempt is pending, or when the last attempt never started", () => {
    expect(launchStarts([stopped, "pending"])).toEqual({ ok: false, reason: "attempt 2: the measuring job has not started yet" });
    expect(launchStarts([started, { ...stopped, attempt: 3 }])).toEqual({ ok: false, reason: "attempt 3, the last one: no measures / reference job: the attempt ended before the measure groups" });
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
