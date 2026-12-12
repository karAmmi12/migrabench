// Le lanceur de la phase D, exécuté pour de vrai (#293, revue de Gemini,
// point 8) : `gh` et `git` sont de faux exécutables en tête du PATH
// (tests/support/fake-cli.mjs), qui rejouent un état scénarisé. L'espacement
// des lancements et les attentes sont injectés à 0 ms par l'environnement.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readJsonFixture, variant } from "./real-fixtures.ts";

const LAUNCHER = fileURLToPath(new URL("../scripts/launch-phase-d.ts", import.meta.url));
const FAKE = fileURLToPath(new URL("support/fake-cli.mjs", import.meta.url));
const BENCH = "c".repeat(40);
const OTHER = "d".repeat(40);
type Json = Record<string, unknown>;
type Call = string[];
interface FakeState extends Json {
  calls?: Call[];
  runs?: Json[];
}

// Ordre du kit (prompts/as-is/campaign.json) : la valeur `candidate` de chaque lancement.
const KIT_ORDER = [
  "",
  "candidates/claude-code-without-framing/run-01/candidate",
  "candidates/antigravity-cli-without-framing/run-01/candidate",
  "candidates/antigravity-cli-without-framing/run-02/candidate",
  "",
  "candidates/claude-code-without-framing/run-02/candidate",
  "candidates/claude-code-without-framing/run-03/candidate",
  "candidates/antigravity-cli-without-framing/run-03/candidate",
  "",
  "candidates/antigravity-cli-without-framing/run-04/candidate",
  "candidates/claude-code-without-framing/run-04/candidate",
  "",
  "candidates/claude-code-without-framing/run-05/candidate",
  "candidates/antigravity-cli-without-framing/run-05/candidate",
  "",
];

// Un dossier de travail : les faux `gh` et `git`, l'état, et le journal (hors du dépôt).
function sandbox(state: FakeState) {
  const dir = mkdtempSync(join(tmpdir(), "launch-phase-d-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const tool of ["gh", "git"]) {
    writeFileSync(join(bin, tool), `#!/bin/sh\nMB_FAKE_TOOL=${tool} exec "${process.execPath}" "${FAKE}" "$@"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const stateFile = join(dir, "state.json");
  writeFileSync(stateFile, JSON.stringify({ git: { head: BENCH, originMain: BENCH, porcelain: "" }, ...state }));
  const journal = join(dir, "journal.json");
  const run = (...args: string[]) => {
    const result = spawnSync(process.execPath, [LAUNCHER, ...args], {
      encoding: "utf8",
      // Un lanceur qui attendrait ses 65 s réelles est coupé.
      timeout: 20_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MB_FAKE_STATE: stateFile, MB_PHASE_D_SPACING_MS: "0", MB_PHASE_D_POLL_MS: "0", MB_PHASE_D_RETRY_MS: "0", MB_PHASE_D_GH_TIMEOUT_MS: "2000" },
    });
    return { status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr };
  };
  return {
    dir,
    journal,
    run,
    state: () => JSON.parse(readFileSync(stateFile, "utf8")) as FakeState,
    readJournal: () => JSON.parse(readFileSync(journal, "utf8")) as { benchCommit: string; spacingMs: number; launches: Json[] },
    writeJournal: (value: unknown) => writeFileSync(journal, JSON.stringify(value)),
  };
}

const dispatches = (state: FakeState) => (state.calls ?? []).filter((call) => call[0] === "gh" && call[1] === "workflow" && call[2] === "run");
const candidateOf = (call: Call) => call.find((arg) => arg.startsWith("candidate="))?.slice("candidate=".length) ?? "";

describe("launch-phase-d launch, against a fake gh", () => {
  it("launches the 15 measures in the order of the kit and journals each run", () => {
    const box = sandbox({});
    const result = box.run("launch", BENCH, box.journal);

    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const calls = dispatches(box.state());
    expect(calls.map(candidateOf)).toEqual(KIT_ORDER);
    for (const call of calls) expect(call.slice(1, 6)).toEqual(["workflow", "run", "measures.yml", "--ref", "main"]);
    const journal = box.readJournal();
    expect(journal.benchCommit).toBe(BENCH);
    expect(journal.spacingMs).toBe(0);
    expect(journal.launches.map(({ rank, candidate, databaseId, headSha }) => ({ rank, candidate, databaseId, headSha }))).toEqual(
      KIT_ORDER.map((candidate, index) => ({ rank: index + 1, candidate, databaseId: 49_000_000_000 + index, headSha: BENCH })),
    );
    expect(result.stdout.trim().split("\n")).toHaveLength(15);
  });

  it("waits for a run that the list does not show yet", () => {
    const box = sandbox({ dispatch: { hiddenForLists: 2 } });
    expect(box.run("launch", BENCH, box.journal).status).toBe(0);
    expect(box.readJournal().launches).toHaveLength(15);
  });

  it("stops on a run created on another commit, and launches nothing more", () => {
    const box = sandbox({ dispatch: { headShaAt: { 3: OTHER } } });
    const result = box.run("launch", BENCH, box.journal);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Launch 3 (antigravity-cli-without-framing run-01) stopped: run 49000000002 is on ${OTHER}, not on the bench commit ${BENCH}`);
    expect(dispatches(box.state())).toHaveLength(3);
  });
});

// Réponses réelles (tests/fixtures/github-api/README.md) : une tentative
// réussie (47002499541), une arrêtée dans changes (48571252443).
const startedJobs = readJsonFixture<Json>("github-api/measures-dispatch-jobs-run47002499541.json");
const refusedJobs = readJsonFixture<Json>("github-api/measures-refused-jobs-run48571252443.json");
const referenceJob = (change: (job: Json) => void) =>
  variant(startedJobs, (copy) => {
    for (const job of copy.jobs as Json[]) if (job.name === "measures / reference") change(job);
  });

describe("launch-phase-d starts, against a fake gh", () => {
  const entry = (databaseId: number) => ({ rank: 1, launch: "reference 1", candidate: "", databaseId, headSha: BENCH, createdAt: "2026-12-03T00:20:46Z", attempts: [] });
  const journalWith = (...ids: number[]) => ({ format: "phase-d-launches/3", benchCommit: BENCH, spacingMs: 65_000, beforeRunId: null, launches: ids.map(entry) });
  const run = (databaseId: number, attempts: number) => ({ databaseId, headSha: BENCH, headBranch: "main", event: "workflow_dispatch", status: "completed", createdAt: "2026-12-03T00:20:46Z", attempts });

  it("writes the real start of the measuring job", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", "--partial", box.journal).status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toEqual([{ attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" }]);
  });

  it("writes nothing while a measuring job is queued", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": referenceJob((job) => Object.assign(job, { status: "queued", conclusion: null, runner_id: null })) } });
    box.writeJournal(journalWith(1));
    const before = readFileSync(box.journal, "utf8");
    const result = box.run("starts", "--partial", box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("attempt 1: the measuring job has not started yet");
    expect(readFileSync(box.journal, "utf8")).toBe(before);
  });

  it("keeps a skipped first attempt visible when the second one started", () => {
    const box = sandbox({ runs: [run(1, 2)], jobs: { "1/1": referenceJob((job) => Object.assign(job, { conclusion: "skipped", runner_id: null })), "1/2": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", "--partial", box.journal).status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toEqual([
      { attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: null, note: "measures / reference never ran (skipped)" },
      { attempt: 2, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" },
    ]);
  });

  it("keeps a first attempt that stopped in changes, over three attempts", () => {
    const box = sandbox({ runs: [run(1, 3)], jobs: { "1/1": refusedJobs, "1/2": referenceJob((job) => Object.assign(job, { started_at: null })), "1/3": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", "--partial", box.journal).status).toBe(0);
    expect((box.readJournal().launches[0]!.attempts as { startedAt: unknown }[]).map(({ startedAt }) => startedAt)).toEqual([null, null, "2026-12-03T00:21:09Z"]);
  });

  // #297, point 1 : la tentative 2 de l'exécution 48598397416 reprend le job
  // de la tentative 1 (réponses réelles).
  it("writes a job taken over by a rerun with the start of the attempt where it ran", () => {
    const box = sandbox({ runs: [run(1, 2)], jobs: { "1/1": readJsonFixture<Json>("github-api/measures-groups-jobs-run48598397416.json"), "1/2": readJsonFixture<Json>("github-api/measures-groups-jobs-run48598397416-attempt2.json") } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", "--partial", box.journal).status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toEqual([
      { attempt: 1, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z" },
      { attempt: 2, jobCreatedAt: "2026-12-10T16:53:57Z", startedAt: "2026-12-10T16:53:59Z", note: "job taken over from attempt 1" },
    ]);
  });

  // #297, point 2 : un journal vide ou incomplet ne passe pas en silence.
  it("refuses an empty journal, even with --partial", () => {
    const box = sandbox({ runs: [] });
    box.writeJournal(journalWith());
    for (const args of [[box.journal], ["--partial", box.journal]]) {
      const result = box.run("starts", ...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Nothing written: the journal holds no launch");
    }
  });

  it("refuses a journal of fewer than the 15 launches of the kit without --partial", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": startedJobs } });
    box.writeJournal(journalWith(1));
    const before = readFileSync(box.journal, "utf8");
    const result = box.run("starts", box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Nothing written: the journal holds 1 launch of the 15 of the kit. To read the starts of a partial journal: node scripts/launch-phase-d.ts starts --partial");
    expect(readFileSync(box.journal, "utf8")).toBe(before);
    expect(box.state().calls ?? []).toEqual([]);
  });

  // Revue de spec : un journal de plus de lancements que le kit n'est pas
  // celui du kit, même avec --partial.
  it("refuses a journal of more launches than the kit, even with --partial", () => {
    const box = sandbox({ runs: [] });
    box.writeJournal(journalWith(...Array.from({ length: 16 }, (_, index) => index + 1)));
    for (const args of [[box.journal], ["--partial", box.journal]]) {
      const result = box.run("starts", ...args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Nothing written: the journal holds 16 launches, more than the 15 of the kit");
    }
    expect(box.state().calls ?? []).toEqual([]);
  });

  it("refuses when the last attempt never started", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": refusedJobs } });
    box.writeJournal(journalWith(1));
    const result = box.run("starts", "--partial", box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("attempt 1, the last one: no measures / reference job");
    expect(existsSync(`${box.journal}.partial`)).toBe(false);
  });
});

// Revue de Gemini de #296, point 3 : rien ne part tant qu'un prérequis manque.
describe("launch-phase-d launch, prerequisites", () => {
  const refuses = (box: ReturnType<typeof sandbox>, message: string, journal = box.journal) => {
    const result = box.run("launch", BENCH, journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(dispatches(box.state())).toEqual([]);
    expect(existsSync(journal)).toBe(false);
  };

  it("refuses a modified worktree", () => {
    refuses(sandbox({ git: { head: BENCH, originMain: BENCH, porcelain: " M scripts/launch-phase-d.ts\n" } }), "the worktree is not clean");
  });

  it("refuses a journal whose directory does not exist", () => {
    const box = sandbox({});
    refuses(box, "no directory", join(box.dir, "missing", "journal.json"));
  });

  // Sous .probes/, ignoré par Git : un ancien lanceur qui l'écrirait ne salit pas l'arbre.
  it("refuses a journal inside the repository, which would make the worktree dirty", () => {
    const box = sandbox({});
    const inside = fileURLToPath(new URL(`../.probes/journal-${process.pid}.json`, import.meta.url));
    mkdirSync(dirname(inside), { recursive: true });
    try {
      refuses(box, "outside the repository", inside);
    } finally {
      rmSync(inside, { force: true });
      rmSync(`${inside}.partial`, { force: true });
    }
  });

  it("refuses while any run of Mesures is not completed", () => {
    for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
      refuses(sandbox({ runs: [{ databaseId: 1, headSha: OTHER, headBranch: "feat/x", event: "pull_request", status, createdAt: "2026-12-11T09:00:00Z", attempts: 1 }] }), `run 1 of measures.yml is ${status}`);
    }
  });

  // Une exécution lancée à la main sur une branche ne passe jamais pour un lancement de main.
  it("reads only the workflow_dispatch runs of main", () => {
    const box = sandbox({ runs: [{ databaseId: 50_000_000_000, headSha: OTHER, headBranch: "feat/x", event: "workflow_dispatch", status: "completed", createdAt: "2026-12-11T09:00:00Z", attempts: 1 }] });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(box.readJournal().launches).toHaveLength(15);
  });
});

// Revue de Gemini de #296, point 1 : une entrée « en cours » s'écrit avant
// chaque lancement ; `resume` reprend sans doublon, ou s'arrête au moindre doute.
describe("launch-phase-d resume", () => {
  const complete = (rank: number, databaseId: number) => ({
    rank,
    launch: rank === 1 ? "reference 1" : `launch ${rank}`,
    candidate: KIT_ORDER[rank - 1],
    dispatchedAt: "2026-12-11T10:00:00.000Z",
    databaseId,
    headSha: BENCH,
    createdAt: `2026-12-11T10:0${rank}:00Z`,
    attempts: [],
  });
  const pending = (rank: number, dispatchedAt: string) => ({ rank, launch: `launch ${rank}`, candidate: KIT_ORDER[rank - 1], dispatchedAt, databaseId: null, headSha: null, createdAt: null, attempts: [] });
  const run = (databaseId: number, createdAt: string, headBranch = "main") => ({ databaseId, headSha: BENCH, headBranch, event: "workflow_dispatch", status: "completed", createdAt, attempts: 1 });
  const journal = (...launches: unknown[]) => ({ format: "phase-d-launches/3", benchCommit: BENCH, spacingMs: 0, beforeRunId: null, launches });

  it("writes the launch as in progress before dispatching it, then resumes after a cut without launching it twice", () => {
    const box = sandbox({ dispatch: { killParentAt: 4 } });
    const cut = box.run("launch", BENCH, box.journal);
    expect(cut.signal).toBe("SIGKILL");
    const afterCut = box.readJournal().launches;
    expect(afterCut).toHaveLength(4);
    expect(afterCut[3]).toMatchObject({ rank: 4, candidate: KIT_ORDER[3], databaseId: null });
    expect(typeof afterCut[3]!.dispatchedAt).toBe("string");

    const resumed = box.run("resume", box.journal);
    expect(resumed.stderr).toBe("");
    expect(resumed.status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(KIT_ORDER);
    const launches = box.readJournal().launches;
    expect(launches.map(({ rank, databaseId }) => ({ rank, databaseId }))).toEqual(KIT_ORDER.map((_, index) => ({ rank: index + 1, databaseId: 49_000_000_000 + index })));
  });

  it("resumes at the next rank when the journal ends on a complete launch", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z"), run(11, "2026-12-11T10:02:00Z")], nextId: 20 });
    box.writeJournal(journal(complete(1, 10), complete(2, 11)));
    expect(box.run("resume", box.journal).status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(KIT_ORDER.slice(2));
    expect(box.readJournal().launches).toHaveLength(15);
  });

  const stops = (box: ReturnType<typeof sandbox>, message: string) => {
    const before = readFileSync(box.journal, "utf8");
    const result = box.run("resume", box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    expect(dispatches(box.state())).toEqual([]);
    expect(readFileSync(box.journal, "utf8")).toBe(before);
  };

  it("stops when a dispatch of main is missing from the journal", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z"), run(11, "2026-12-11T10:02:00Z"), run(12, "2026-12-11T10:03:00Z")] });
    box.writeJournal(journal(complete(1, 10), complete(2, 11)));
    stops(box, "run 12 of measures.yml, dispatched on main, is not in the journal");
  });

  it("ignores a dispatch on a branch", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z"), run(11, "2026-12-11T10:02:00Z"), run(12, "2026-12-11T10:03:00Z", "feat/x")], nextId: 20 });
    box.writeJournal(journal(complete(1, 10), complete(2, 11)));
    expect(box.run("resume", box.journal).status).toBe(0);
  });

  it("stops when no run matches the launch in progress", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z")] });
    box.writeJournal(journal(complete(1, 10), pending(2, "2026-12-11T10:05:00.000Z")));
    stops(box, "launch 2 is in progress in the journal, and no run of measures.yml was dispatched on main after it");
  });

  it("stops when several runs match the launch in progress", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z"), run(11, "2026-12-11T10:06:00Z"), run(12, "2026-12-11T10:06:30Z")] });
    box.writeJournal(journal(complete(1, 10), pending(2, "2026-12-11T10:05:00.000Z")));
    stops(box, "launch 2 is in progress in the journal, and runs 11, 12 could be its run");
  });

  it("stops when main moved or HEAD is not the bench commit of the journal", () => {
    const moved = sandbox({ git: { head: BENCH, originMain: OTHER, porcelain: "" }, runs: [run(10, "2026-12-11T10:01:00Z")] });
    moved.writeJournal(journal(complete(1, 10)));
    stops(moved, `origin/main ${OTHER}, where the bench commit is ${BENCH}`);
    const head = sandbox({ git: { head: OTHER, originMain: BENCH, porcelain: "" }, runs: [run(10, "2026-12-11T10:01:00Z")] });
    head.writeJournal(journal(complete(1, 10)));
    stops(head, `HEAD is ${OTHER}`);
  });

  it("stops on a modified worktree", () => {
    const box = sandbox({ git: { head: BENCH, originMain: BENCH, porcelain: " M x\n" }, runs: [run(10, "2026-12-11T10:01:00Z")] });
    box.writeJournal(journal(complete(1, 10)));
    stops(box, "the worktree is not clean");
  });

  it("stops on a journal of another format", () => {
    const box = sandbox({ runs: [run(10, "2026-12-11T10:01:00Z")] });
    box.writeJournal({ ...journal(complete(1, 10)), format: "phase-d-launches/1" });
    stops(box, "is in format phase-d-launches/1");
  });

  it("has nothing to do on a complete journal", () => {
    const box = sandbox({ runs: KIT_ORDER.map((_, index) => run(10 + index, `2026-12-11T10:${String(index).padStart(2, "0")}:00Z`)) });
    box.writeJournal(journal(...KIT_ORDER.map((_, index) => complete(index + 1, 10 + index))));
    const result = box.run("resume", box.journal);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("The 15 launches are in the journal: nothing to resume.");
    expect(dispatches(box.state())).toEqual([]);
  });
});

// Revue de Gemini de #296, point 2 : les lectures de l'API se réessaient,
// jamais un lancement ; chaque appel à gh a un délai.
describe("launch-phase-d, network errors", () => {
  const lists = (state: FakeState) => (state.calls ?? []).filter((call) => call[0] === "gh" && call[1] === "run" && call[2] === "list");

  it("retries a read that fails while polling, without launching twice", () => {
    // Liste 1 : prérequis ; 2 : dernière exécution avant le premier lancement ; 3 et 4 : relectures du lancement 1.
    const box = sandbox({ fail: { list: [3, 4] } });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(KIT_ORDER);
  });

  it("retries a read that does not answer", () => {
    const box = sandbox({ hang: { list: [3] } });
    expect(box.run("launch", BENCH, box.journal).status).toBe(0);
    expect(dispatches(box.state())).toHaveLength(15);
  });

  it("stops cleanly when the reads keep failing, the launch left in progress", () => {
    const box = sandbox({ fail: { list: [3, 4, 5] } });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("error connecting to api.github.com");
    expect(result.stderr).toContain(`node scripts/launch-phase-d.ts resume ${box.journal}`);
    expect(result.stderr).not.toMatch(/\n\s+at /);
    expect(dispatches(box.state())).toHaveLength(1);
    expect(box.readJournal().launches).toMatchObject([{ rank: 1, databaseId: null }]);

    // La reprise retrouve l'exécution du lancement 1 et poursuit.
    const resumed = box.run("resume", box.journal);
    expect(resumed.status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(KIT_ORDER);
  });

  it("never retries a failed dispatch: it stops, the launch left in progress", () => {
    const box = sandbox({ fail: { dispatch: [5] } });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HTTP 502");
    expect(result.stderr).toContain(`node scripts/launch-phase-d.ts resume ${box.journal}`);
    expect(dispatches(box.state())).toHaveLength(5);
    expect(box.readJournal().launches.at(-1)).toMatchObject({ rank: 5, databaseId: null });

    // Aucune exécution n'a été créée : la reprise s'arrête, et dit quoi faire.
    const stopped = box.run("resume", box.journal);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain("launch 5 is in progress in the journal, and no run of measures.yml was dispatched on main after it");
    expect(stopped.stderr).toContain("remove its entry (rank 5) from the journal");
    expect(dispatches(box.state())).toHaveLength(5);
  });

  it("never retries a dispatch that does not answer, and finds its run on resume", () => {
    const box = sandbox({ hang: { dispatch: [2] } });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("timed out");
    expect(dispatches(box.state())).toHaveLength(2);

    const resumed = box.run("resume", box.journal);
    expect(resumed.stderr).toBe("");
    expect(resumed.status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(KIT_ORDER);
  });

  // Relecture de Gemini de 3bd0b69, bloquant 1 : le lancement du rang 1
  // échoue. La reprise s'arrête et dit de retirer l'entrée ; après le retrait,
  // elle lance le rang 1, sans prendre pour lui une exécution antérieure au
  // départ de `launch`, ni refuser les anciennes exécutions de main.
  const firstDispatchFails = (previous: Json) => {
    const box = sandbox({ runs: [previous], fail: { dispatch: [1] } });
    const result = box.run("launch", BENCH, box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HTTP 502");
    const journal = box.readJournal() as { beforeRunId?: unknown; launches: Json[] };
    expect(journal.beforeRunId).toBe(previous.databaseId);
    expect(journal.launches).toMatchObject([{ rank: 1, databaseId: null }]);

    const stopped = box.run("resume", box.journal);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain("remove its entry (rank 1) from the journal");
    expect(box.readJournal().launches).toMatchObject([{ rank: 1, databaseId: null }]);

    // La procédure de docs/campagne-entreprise.md : retirer l'entrée, puis reprendre.
    box.writeJournal({ ...box.readJournal(), launches: [] });
    const resumed = box.run("resume", box.journal);
    expect(resumed.stderr).toBe("");
    expect(resumed.status).toBe(0);
    // Le lancement qui a échoué, puis les quinze : ni doublon, ni rang sauté.
    expect(dispatches(box.state()).map(candidateOf)).toEqual(["", ...KIT_ORDER]);
    expect(box.readJournal().launches.map(({ rank, databaseId }) => ({ rank, databaseId }))).toEqual(KIT_ORDER.map((_, index) => ({ rank: index + 1, databaseId: 49_000_000_000 + index })));
  };

  it("resumes at rank 1 after its dispatch failed, past an old run of main", () => {
    firstDispatchFails({ databaseId: 47_002_499_541, headSha: OTHER, headBranch: "main", event: "workflow_dispatch", status: "completed", createdAt: "2026-12-03T00:20:46Z", attempts: 1 });
  });

  it("resumes at rank 1 after its dispatch failed, never taking a run created just before launch for it", () => {
    const justBefore = new Date(Date.now() - 20_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    firstDispatchFails({ databaseId: 48_999_999_999, headSha: BENCH, headBranch: "main", event: "workflow_dispatch", status: "completed", createdAt: justBefore, attempts: 1 });
  });

  it("retries the reads of starts", () => {
    const run = { databaseId: 1, headSha: BENCH, headBranch: "main", event: "workflow_dispatch", status: "completed", createdAt: "2026-12-03T00:20:46Z", attempts: 1 };
    const box = sandbox({ runs: [run], jobs: { "1/1": startedJobs }, fail: { api: [1, 3] } });
    box.writeJournal({ format: "phase-d-launches/3", benchCommit: BENCH, spacingMs: 0, beforeRunId: null, launches: [{ rank: 1, launch: "reference 1", candidate: "", dispatchedAt: "2026-12-03T00:20:40.000Z", databaseId: 1, headSha: BENCH, createdAt: "2026-12-03T00:20:46Z", attempts: [] }] });
    expect(box.run("starts", "--partial", box.journal).status).toBe(0);
    expect(lists(box.state())).toEqual([]);
  });
});

// Revue de Gemini de #296, point 5 : le mode à blanc joue les prérequis, et
// ne lance ni n'écrit rien.
describe("launch-phase-d plan", () => {
  it("prints the 15 launches with their exact gh command, and launches nothing", () => {
    const box = sandbox({});
    const result = box.run("plan", BENCH);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const lines = result.stdout.trim().split("\n");
    const launches = lines.filter((line) => /^\d+ ; /.test(line));
    expect(launches).toHaveLength(15);
    expect(launches[0]).toBe("1 ; reference 1 ; (reference) ; gh workflow run measures.yml --ref main");
    expect(launches[1]).toBe("2 ; claude-code-without-framing run-01 ; candidates/claude-code-without-framing/run-01/candidate ; gh workflow run measures.yml --ref main -f candidate=candidates/claude-code-without-framing/run-01/candidate");
    expect(launches.map((line) => line.split(" ; ")[2])).toEqual(KIT_ORDER.map((candidate) => (candidate === "" ? "(reference)" : candidate)));
    expect(result.stdout).toContain(`Prerequisites met at ${BENCH}: nothing launched, nothing written.`);
    expect(dispatches(box.state())).toEqual([]);
    expect(existsSync(box.journal)).toBe(false);
  });

  it("refuses as launch would", () => {
    const box = sandbox({ runs: [{ databaseId: 1, headSha: OTHER, headBranch: "feat/x", event: "pull_request", status: "in_progress", createdAt: "2026-12-11T09:00:00Z", attempts: 1 }] });
    const result = box.run("plan", BENCH);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("run 1 of measures.yml is in_progress");
    const dirty = sandbox({ git: { head: BENCH, originMain: BENCH, porcelain: "?? x\n" } });
    expect(dirty.run("plan", BENCH).stderr).toContain("the worktree is not clean");
  });
});
