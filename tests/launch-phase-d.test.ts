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
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MB_FAKE_STATE: stateFile, MB_PHASE_D_SPACING_MS: "0", MB_PHASE_D_POLL_MS: "0", MB_PHASE_D_RETRY_MS: "0" },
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
  const journalWith = (...ids: number[]) => ({ format: "phase-d-launches/2", benchCommit: BENCH, spacingMs: 65_000, launches: ids.map(entry) });
  const run = (databaseId: number, attempts: number) => ({ databaseId, headSha: BENCH, headBranch: "main", event: "workflow_dispatch", status: "completed", createdAt: "2026-12-03T00:20:46Z", attempts });

  it("writes the real start of the measuring job", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", box.journal).status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toEqual([{ attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" }]);
  });

  it("writes nothing while a measuring job is queued", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": referenceJob((job) => Object.assign(job, { status: "queued", conclusion: null, runner_id: null })) } });
    box.writeJournal(journalWith(1));
    const before = readFileSync(box.journal, "utf8");
    const result = box.run("starts", box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("attempt 1: the measuring job has not started yet");
    expect(readFileSync(box.journal, "utf8")).toBe(before);
  });

  it("keeps a skipped first attempt visible when the second one started", () => {
    const box = sandbox({ runs: [run(1, 2)], jobs: { "1/1": referenceJob((job) => Object.assign(job, { conclusion: "skipped", runner_id: null })), "1/2": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", box.journal).status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toEqual([
      { attempt: 1, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: null, note: "measures / reference never ran (skipped)" },
      { attempt: 2, jobCreatedAt: "2026-12-03T00:21:06Z", startedAt: "2026-12-03T00:21:09Z" },
    ]);
  });

  it("keeps a first attempt that stopped in changes, over three attempts", () => {
    const box = sandbox({ runs: [run(1, 3)], jobs: { "1/1": refusedJobs, "1/2": referenceJob((job) => Object.assign(job, { started_at: null })), "1/3": startedJobs } });
    box.writeJournal(journalWith(1));
    expect(box.run("starts", box.journal).status).toBe(0);
    expect((box.readJournal().launches[0]!.attempts as { startedAt: unknown }[]).map(({ startedAt }) => startedAt)).toEqual([null, null, "2026-12-03T00:21:09Z"]);
  });

  it("refuses when the last attempt never started", () => {
    const box = sandbox({ runs: [run(1, 1)], jobs: { "1/1": refusedJobs } });
    box.writeJournal(journalWith(1));
    const result = box.run("starts", box.journal);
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
