// Le lanceur étendu au kit du cadrage (#317, revue de conception, A1 à A5) :
// le kit donné, l'ordre de test des 25 lancements, la répétition sur une
// branche et les démarrages dans le désordre.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Journal } from "../scripts/phase-d-launches.ts";
import { readJsonFixture, variant } from "./real-fixtures.ts";
import { AS_IS, AS_IS_KIT, BENCH, candidateOf, dispatches, FRAMING, type Json, kitCitation, OTHER, sandbox } from "./support/launcher-sandbox.ts";
import { testKit, testOrderRepository } from "./support/test-order.ts";

// Chaque cas lance le lanceur et ses faux outils, un processus par appel : le
// délai de 5 s par défaut ne tient pas sur une machine chargée.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

// Dépôts jetables, supprimés à la fin (le lien node_modules, pas sa cible).
const repositories: string[] = [];
const repositoryWith = (...kit: Parameters<typeof testOrderRepository>) => {
  const repository = testOrderRepository(...kit);
  repositories.push(dirname(repository.root));
  return repository;
};
afterAll(() => {
  for (const dir of repositories) rmSync(dir, { recursive: true, force: true });
});

type Box = ReturnType<typeof sandbox>;
const refuses = (box: Box, args: string[], message: string) => {
  const result = box.run(...args);
  expect(result.stderr).toContain(message);
  expect(result.status).toBe(1);
  expect(dispatches(box.state())).toEqual([]);
};

const path = (id: string, rank: number) => `candidates/${id}/run-0${rank}/candidate`;
const A = (rank: number) => path("claude-code-without-framing", rank);
const B = (rank: number) => path("antigravity-cli-without-framing", rank);
const C = (rank: number) => path("claude-code-with-framing", rank);
const D = (rank: number) => path("antigravity-cli-with-framing", rank);
// Tableau de la spec 07, « Mesure », point 3.
const ORDER = ["", A(1), B(1), C(1), D(1), B(2), "", C(2), D(2), A(2), C(3), D(3), "", A(3), B(3), D(4), A(4), B(4), "", C(4), A(5), B(5), C(5), D(5), ""];

const startedJobs = readJsonFixture<Json>("github-api/measures-dispatch-jobs-run47002499541.json");
const startedAt = (at: string) =>
  variant(startedJobs, (copy) => {
    for (const job of copy.jobs as Json[]) if (job.name === "measures / reference") Object.assign(job, { created_at: at, started_at: at });
  });
const minute = (n: number) => new Date(Date.parse("2026-12-30T10:00:00Z") + n * 60_000).toISOString().replace(".000Z", "Z");

describe("the kit given to the launcher", () => {
  it("is required, and is one of the two kits", () => {
    refuses(sandbox({}), ["plan", BENCH], "--kit prompts/as-is/campaign.json or --kit prompts/framing/campaign.json");
    const box = sandbox({});
    refuses(box, ["launch", BENCH, box.journal], "--kit prompts/as-is/campaign.json or --kit prompts/framing/campaign.json");
    refuses(box, ["launch", "--kit", "tests/fixtures/campaign.json", BENCH, box.journal], "--kit prompts/as-is/campaign.json or --kit prompts/framing/campaign.json");
    expect(existsSync(box.journal)).toBe(false);
  });

  it("gives the fifteen launches of December for the AS-IS kit", () => {
    const december = JSON.parse(readFileSync(new URL("../results/campaigns/20261211-fcd6236-as-is.launches.json", import.meta.url), "utf8")) as { launches: { rank: number; launch: string; candidate: string }[] };
    const result = sandbox({}).run("plan", "--kit", AS_IS, BENCH);
    expect(result.status).toBe(0);
    const lines = result.stdout.split("\n").filter((line) => /^\d+ ; /.test(line)).map((line) => line.split(" ; ").slice(0, 3));
    expect(lines).toEqual(december.launches.map(({ rank, launch, candidate }) => [String(rank), launch, candidate === "" ? "(reference)" : candidate]));
  });

  it("is written in the journal, with its digest", () => {
    const box = sandbox({});
    expect(box.run("launch", "--kit", AS_IS, BENCH, box.journal).status).toBe(0);
    expect(box.readJournal()).toMatchObject({ format: "phase-d-launches/4", kit: AS_IS_KIT });
  });

  it("stops resume and starts when it is not the one of the journal", () => {
    const box = sandbox({});
    for (const [kit, message] of [
      [{ ...AS_IS_KIT, digest: `sha256:${"0".repeat(64)}` }, "has changed since the journal"],
      [{ ...AS_IS_KIT, path: "package.json" }, "names the kit package.json"],
      [undefined, "names the kit undefined"],
    ] as const) {
      box.writeJournal({ format: "phase-d-launches/4", kit, benchCommit: BENCH, spacingMs: 0, beforeRunId: null, launches: [] });
      refuses(box, ["resume", box.journal], message);
      refuses(box, ["starts", "--partial", box.journal], message);
    }
  });

  it("refuses a kit in the format of the other campaign, or that does not exist yet", () => {
    const repository = repositoryWith({ ...testKit(), format: "kit-campaign/1", dockerVm: { memoryBytes: 1, desktop: "x" } });
    refuses(sandbox({}, repository), ["plan", "--kit", FRAMING, repository.benchCommit], "is in format kit-campaign/1, where kit-campaign/2 is expected");
    // Un rang manquant : refusé par la forme du kit, sans trace d'erreur brute.
    const short = repositoryWith(testKit(testKit().phaseD.filter((entry) => !("rank" in entry && entry.rank === 5))));
    const refused = sandbox({}, short).run("plan", "--kit", FRAMING, short.benchCommit);
    expect(refused.stderr).toContain(`Refused: ${FRAMING} gives ranks 1, 2, 3, 4 of claude-code-without-framing`);
    expect(refused.stderr).not.toMatch(/\n\s+at /);
    const without = repositoryWith(null);
    refuses(sandbox({}, without), ["plan", "--kit", FRAMING, without.benchCommit], `no kit ${FRAMING}`);
  });
});

describe("the test order of the 25 launches", () => {
  let repository: { root: string; benchCommit: string };
  beforeAll(() => {
    repository = repositoryWith();
  });

  it("is planned in full and ends on a reference, nothing launched", () => {
    const box = sandbox({}, repository);
    const result = box.run("plan", "--kit", FRAMING, repository.benchCommit);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const lines = result.stdout.split("\n").filter((line) => /^\d+ ; /.test(line)).map((line) => line.split(" ; "));
    expect(lines.map(([rank]) => Number(rank))).toEqual(ORDER.map((_, index) => index + 1));
    expect(lines.map((line) => line[2])).toEqual(ORDER.map((candidate) => (candidate === "" ? "(reference)" : candidate)));
    expect(lines.at(-1)![1]).toBe("reference 5");
    expect(result.stdout).toContain(`25 launches of ${FRAMING}`);
    expect(dispatches(box.state())).toEqual([]);
  });

  it("is launched, cut, resumed without a double, then its starts are read", () => {
    const box = sandbox({ dispatch: { killParentAt: 17 } }, repository);
    expect(box.run("launch", "--kit", FRAMING, repository.benchCommit, box.journal).signal).toBe("SIGKILL");
    const resumed = box.run("resume", box.journal);
    expect(resumed.stderr).toBe("");
    expect(resumed.status).toBe(0);
    expect(dispatches(box.state()).map(candidateOf)).toEqual(ORDER);
    expect(box.readJournal()).toMatchObject({ kit: kitCitation(FRAMING, repository.root), benchCommit: repository.benchCommit });

    // Le rang 9 démarre avant le rang 8 ; le rang 3 est relancé après la fin.
    box.setState((state) => {
      state.runs!.forEach((run, index) => Object.assign(run, { status: "completed", attempts: index === 2 ? 2 : 1 }));
      state.jobs = Object.fromEntries(state.runs!.map(({ databaseId }, index) => [`${String(databaseId)}/1`, startedAt(minute(index === 8 ? 6.5 : index))]));
      Object.assign(state.jobs as Json, { [`${String(state.runs![2]!.databaseId)}/2`]: startedAt(minute(120)) });
    });
    const starts = box.run("starts", box.journal);
    expect(starts.stderr).toBe("");
    expect(starts.status).toBe(0);
    expect(box.readJournal().launches.map(({ attempts }) => (attempts as unknown[]).length)).toEqual(ORDER.map((_, index) => (index === 2 ? 2 : 1)));
    expect(starts.stdout.split("\n").filter((line) => line.startsWith("Out of order"))).toEqual([
      `Out of order: launch 4 started at ${minute(3)}, not after launch 3 (${minute(120)})`,
      `Out of order: launch 9 started at ${minute(6.5)}, not after launch 8 (${minute(7)})`,
    ]);
  });

  it("is refused when it is incomplete", () => {
    const references = [1, 2, 3, 4].map((reference) => ({ reference }));
    const runs = (...ids: string[]) => ids.flatMap((configuration) => [1, 2, 3, 4, 5].map((rank) => ({ configuration, rank })));
    const incomplete = repositoryWith(testKit([...references, ...runs("claude-code-without-framing", "antigravity-cli-without-framing", "claude-code-with-framing"), { reference: 5 }]));
    const box = sandbox({}, incomplete);
    refuses(box, ["plan", "--kit", FRAMING, incomplete.benchCommit], `${FRAMING}: the order has no launch of antigravity-cli-with-framing`);
    refuses(box, ["launch", "--kit", FRAMING, incomplete.benchCommit, box.journal], `${FRAMING}: the order has no launch of antigravity-cli-with-framing`);
    expect(existsSync(box.journal)).toBe(false);
  });

  it("is refused on a commit that is not the head of main, or a modified worktree", () => {
    const box = sandbox({});
    box.setState((state) => Object.assign(state.git as Json, { originMain: OTHER }));
    refuses(box, ["launch", "--kit", AS_IS, BENCH, box.journal], `origin/main ${OTHER}, where the bench commit is ${BENCH}`);
    const real = repositoryWith();
    writeFileSync(join(real.root, "prompts/framing/campaign.json"), "{}");
    refuses(sandbox({}, real), ["plan", "--kit", FRAMING, real.benchCommit], "the worktree is not clean");
  });
});

describe("rehearse, one diagnostic launch on a branch", () => {
  const BRANCH = "feat/317-launcher";
  const onBranch = (state: Json = {}) => sandbox({ git: { head: BENCH, originMain: OTHER, porcelain: "", branches: { [BRANCH]: BENCH } }, ...state });

  it("launches the first candidate of the AS-IS kit on the branch, once, in a marked journal", () => {
    const box = onBranch();
    const result = box.run("rehearse", BRANCH, box.journal);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(dispatches(box.state())).toEqual([["gh", "workflow", "run", "measures.yml", "--ref", BRANCH, "-f", `candidate=${A(1)}`]]);
    expect(box.readJournal()).toMatchObject({ rehearsal: BRANCH, benchCommit: BENCH, kit: AS_IS_KIT, launches: [{ rank: 2, candidate: A(1), databaseId: 49_000_000_000, headSha: BENCH }] });
  });

  it("never launches on main", () => {
    for (const branch of ["main", "HEAD", "refs/heads/main", "heads/main"]) {
      const box = sandbox({ git: { head: BENCH, originMain: BENCH, porcelain: "", branches: { HEAD: BENCH, "refs/heads/main": BENCH, "heads/main": BENCH } } });
      refuses(box, ["rehearse", branch, box.journal], "a rehearsal runs on a branch, never on main");
      expect(existsSync(box.journal)).toBe(false);
    }
  });

  it("refuses an unpublished commit, a modified worktree, an active run, an existing journal", () => {
    const unpublished = onBranch({ git: { head: BENCH, originMain: OTHER, porcelain: "", branches: { [BRANCH]: OTHER } } });
    refuses(unpublished, ["rehearse", BRANCH, unpublished.journal], `origin/${BRANCH} ${OTHER}`);
    const dirty = onBranch({ git: { head: BENCH, originMain: OTHER, porcelain: " M x\n", branches: { [BRANCH]: BENCH } } });
    refuses(dirty, ["rehearse", BRANCH, dirty.journal], "the worktree is not clean");
    const busy = onBranch({ runs: [{ databaseId: 1, headSha: OTHER, headBranch: "feat/x", event: "pull_request", status: "queued", createdAt: minute(0), attempts: 1 }] });
    refuses(busy, ["rehearse", BRANCH, busy.journal], "run 1 of measures.yml is queued");
    const again = onBranch();
    again.writeJournal({});
    refuses(again, ["rehearse", BRANCH, again.journal], "a journal is never overwritten");
  });

  it("is read by starts as a complete journal, and refused by resume", () => {
    const box = onBranch();
    expect(box.run("rehearse", BRANCH, box.journal).status).toBe(0);
    box.setState((state) => {
      Object.assign(state, { jobs: { "49000000000/1": startedJobs } });
    });
    const starts = box.run("starts", box.journal);
    expect(starts.stderr).toBe("");
    expect(starts.status).toBe(0);
    expect(box.readJournal().launches[0]!.attempts).toHaveLength(1);
    const before = dispatches(box.state()).length;
    const resumed = box.run("resume", box.journal);
    expect(resumed.status).toBe(1);
    expect(resumed.stderr).toContain("is the journal of a rehearsal");
    expect(dispatches(box.state())).toHaveLength(before);
  });

  it("does not suggest resume when its launch fails", () => {
    const box = onBranch({ fail: { dispatch: [1] } });
    const result = box.run("rehearse", BRANCH, box.journal);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HTTP 502");
    expect(result.stderr).not.toContain("launch-phase-d.ts resume");
  });

  // Le journal de la seule répétition réelle (#317), exécution 52619195593.
  it("ran for real on a branch: its journal holds one started launch, on the bench commit", () => {
    const journal = JSON.parse(readFileSync(new URL("../results/rehearsals/20261229-6de1ba47-launcher.launches.json", import.meta.url), "utf8")) as Journal;
    expect(journal).toMatchObject({ format: "phase-d-launches/4", kit: AS_IS_KIT, rehearsal: "feat/317-launcher-25-measures", spacingMs: 65_000 });
    expect(journal.launches.map(({ rank, candidate, databaseId, headSha }) => ({ rank, candidate, databaseId, headSha }))).toEqual([{ rank: 2, candidate: A(1), databaseId: 52_619_195_593, headSha: journal.benchCommit }]);
    expect(journal.launches[0]!.attempts).toEqual([{ attempt: 1, jobCreatedAt: "2026-12-29T21:37:56Z", startedAt: "2026-12-29T21:37:58Z" }]);
  });
});
