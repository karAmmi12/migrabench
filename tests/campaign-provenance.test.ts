// Contrôle en CI, contre l'API GitHub, du relevé des exécutions d'étalonnage
// et des résultats d'étalonnage versionnés (#249 ; revue de conception A4, C1,
// D5, E1, et correction de Karim sur l'expiration). Les réponses de l'API sont
// de vraies réponses (tests/fixtures/github-api/calibration-runs/PROVENANCE.md)
// ; les cas négatifs en sont des variantes.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../shared/root.ts";
import {
  awaitHeadRun,
  calibrationResultProblems,
  campaignsToCheck,
  changedPaths,
  collectSnapshot,
  type Download,
  listRuns,
  PRODUCER_WORKFLOW,
  producerProblems,
  snapshotDifferences,
} from "../scripts/campaign-provenance.ts";
import { type GithubApi, ProvenanceUnavailable } from "../scripts/counted-provenance.ts";
import { calibrationAttempts } from "../score/calibration-runs.ts";
import { apiFixture, FROZEN_AT, realSnapshot, RESULT_FILE, RESULT_TEXT, runNumbered, WINDOW } from "./score/calibration-run-fixtures.ts";

const REPOSITORY = "karAmmi12/migrabench";
type Json = Record<string, any>;

// L'API, servie depuis les vraies réponses ; `change` modifie une réponse.
function api(change: (path: string, body: Json) => Json | undefined = (_, body) => body): GithubApi & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async get(path) {
      asked.push(path);
      const local = path.replace(`repos/${REPOSITORY}/actions/`, "");
      let name: string | undefined;
      let match = /^workflows\/calibration\.yml\/runs\?per_page=100&page=(\d+)$/.exec(local);
      // Au-delà de la dernière page, l'API rend une liste vide.
      if (match) name = `runs-page${Math.min(Number(match[1]), 2)}.json`;
      const beyond = match !== null && Number(match[1]) > 2;
      match = /^runs\/(\d+)\/attempts\/(\d+)$/.exec(local);
      if (match) name = `run${match[1]}-attempt${match[2]}.json`;
      match = /^runs\/(\d+)\/attempts\/(\d+)\/jobs\?per_page=100$/.exec(local);
      if (match) name = `jobs-run${match[1]}-attempt${match[2]}.json`;
      match = /^runs\/(\d+)\/artifacts\?per_page=100$/.exec(local);
      if (match) name = `artifacts-run${match[1]}.json`;
      let body: Json | undefined;
      try {
        body = name === undefined ? undefined : apiFixture<Json>(name);
      } catch {
        body = undefined;
      }
      if (beyond) body = { ...body, workflow_runs: [] };
      const changed = change(local, body ?? {});
      return changed === undefined || (body === undefined && Object.keys(changed).length === 0) ? { found: false } : { found: true, body: changed };
    },
  };
}

const collect = (given: GithubApi = api()) => collectSnapshot(given, REPOSITORY, FROZEN_AT, { runId: "47300000000", attempt: 1 }, "2026-12-04T14:30:00Z");

describe("the snapshot collected from the API", () => {
  it("is the window of real runs from the anchor, with the jobs of each attempt", async () => {
    const snapshot = await collect();

    expect(snapshot.runs.map(({ id }) => id)).toEqual(WINDOW);
    expect(calibrationAttempts(snapshot, FROZEN_AT)).toEqual(calibrationAttempts(realSnapshot(), FROZEN_AT));
  });

  it("reads every attempt of a rerun by its own endpoint (B1)", async () => {
    const first = apiFixture<Json>("run47228518130-attempt1.json");
    const given = api((path, body) => {
      if (path.includes("runs?per_page")) for (const run of body.workflow_runs) if (run.id === 47228518130) run.run_attempt = 2;
      if (path === "runs/47228518130/attempts/2") return { ...first, run_attempt: 2, conclusion: "cancelled", run_started_at: "2026-12-04T02:00:00Z" };
      if (path === "runs/47228518130/attempts/2/jobs?per_page=100") return apiFixture<Json>("jobs-run47228518130-attempt1.json");
      return body;
    });
    const run = (await collect(given)).runs.find(({ id }) => id === 47228518130)!;

    expect(run.attempts.map(({ run_attempt, conclusion }) => [run_attempt, conclusion])).toEqual([[1, "success"], [2, "cancelled"]]);
  });

  it.each([
    ["a list shorter than its total_count (A4)", (path: string, body: Json) => (path.endsWith("page=2") ? { ...body, workflow_runs: body.workflow_runs.slice(1) } : body), "total_count"],
    ["an attempt that cannot be read (B1)", (path: string, body: Json) => (path === "runs/47228518130/attempts/1/jobs?per_page=100" ? undefined : body), "47228518130"],
    ["a page of jobs that is not whole", (path: string, body: Json) => (path === "runs/47228518130/attempts/1/jobs?per_page=100" ? { ...body, total_count: 101 } : body), "jobs"],
  ])("is not made from %s", async (_label, change, message) => {
    await expect(collect(api(change))).rejects.toThrow(message);
  });

  it("is not made when the API does not answer: never a success", async () => {
    const down: GithubApi = { get: () => Promise.reject(new ProvenanceUnavailable("HTTP 502")) };

    await expect(listRuns(down, REPOSITORY)).rejects.toThrow(ProvenanceUnavailable);
  });

  it("refuses a gap in the real run numbers, as the one left by a deleted run (C1)", async () => {
    const without = api((path, body) => (path.includes("runs?per_page") ? { total_count: body.total_count - 1, workflow_runs: body.workflow_runs.filter((run: Json) => run.id !== 47228518130) } : body));

    await expect(collect(without)).rejects.toThrow("run numbers 169");
  });
});

describe("the versioned snapshot against a fresh one", () => {
  it("agrees, even with later runs that calibrate nothing", () => {
    const versioned = realSnapshot();
    versioned.runs = versioned.runs.slice(0, -2);

    expect(snapshotDifferences(versioned, realSnapshot(), FROZEN_AT)).toEqual([]);
  });

  it.each([
    ["a run that left the snapshot", (versioned: ReturnType<typeof realSnapshot>) => void versioned.runs.splice(2, 1), "run 47220776661"],
    ["a changed commit", (versioned: ReturnType<typeof realSnapshot>) => void (runNumbered(versioned, 166).head_sha = "0".repeat(40)), "run 47165507838"],
    ["a changed job conclusion", (versioned: ReturnType<typeof realSnapshot>) => void (runNumbered(versioned, 166).attempts[0]!.jobs[0]!.conclusion = "failure"), "run 47165507838"],
    ["a later calibration attempt", (versioned: ReturnType<typeof realSnapshot>) => void (versioned.runs = versioned.runs.slice(0, 4)), "run 47228518130 attempt 1"],
    ["a run the API no longer lists", (versioned: ReturnType<typeof realSnapshot>) => void versioned.runs.push({ ...versioned.runs.at(-1)!, id: 5, run_number: 175 }), "run 5"],
  ])("disagrees on %s", (_label, change, message) => {
    const versioned = realSnapshot();
    change(versioned);

    expect(snapshotDifferences(versioned, realSnapshot(), FROZEN_AT).join("\n")).toContain(message);
  });
});

const file = (name: string, content: string): Download => async () => new Map([[name, content]]);

describe("the CI run that produced the versioned snapshot", () => {
  const snapshot = realSnapshot();
  const text = JSON.stringify(snapshot);
  const producer = (change: Partial<Json> = {}) =>
    api((path, body) => {
      if (path === "runs/47300000000/attempts/1") return { path: PRODUCER_WORKFLOW, event: "pull_request", repository: { full_name: REPOSITORY }, ...change };
      if (path === "runs/47300000000/artifacts?per_page=100") return { total_count: 1, artifacts: [{ name: "calibration-runs-1", expired: false }] };
      return body;
    });
  const problems = (given: GithubApi, download: Download = file("x.calibration-runs.json", text)) => producerProblems(given, download, REPOSITORY, "x.calibration-runs.json", text, snapshot);

  it("proves the file: its artifact holds the same bytes", async () => {
    expect(await problems(producer())).toEqual([]);
  });

  it.each([
    ["another workflow", producer({ path: ".github/workflows/tests.yml" }), undefined, "tests.yml"],
    ["another repository", producer({ repository: { full_name: "someone/else" } }), undefined, "someone/else"],
    ["other bytes", producer(), file("x.calibration-runs.json", `${text} `), "differs"],
    ["no artifact", api(), undefined, "does not exist"],
  ])("does not with %s", async (_label, given, download, message) => {
    expect((await problems(given, download)).join("\n")).toContain(message);
  });
});

describe("a versioned calibration result (D5)", () => {
  const name = RESULT_FILE.split("/").at(-1)!;
  const problems = (given: GithubApi, download: Download = file(name, RESULT_TEXT)) =>
    calibrationResultProblems(given, download, REPOSITORY, RESULT_FILE, RESULT_TEXT);

  it("is the file of the artifact of its run: the real result of run 47228518130", async () => {
    expect(await problems(api())).toEqual([]);
  });

  it.each([
    ["a retouched reading", api(), file(name, RESULT_TEXT.replace('"reading": 1', '"reading": 9')), "differs"],
    ["an expired artifact (D3)", api((path, body) => (path.endsWith("artifacts?per_page=100") ? { ...body, artifacts: body.artifacts.map((a: Json) => ({ ...a, expired: true })) } : body)), undefined, "expired"],
    ["another commit", api((path, body) => (path === "runs/47228518130/attempts/1" ? { ...body, head_sha: "0".repeat(40) } : body)), undefined, "head_sha"],
    ["no run", api((path, body) => (path === "runs/47228518130/attempts/1" ? undefined : body)), undefined, "does not exist"],
  ])("is refused with %s", async (_label, given, download, message) => {
    expect((await problems(given, download)).join("\n")).toContain(message);
  });
});

describe("the campaigns a pull request has to check against the API", () => {
  const campaign = { format: "campaign/2", benchCommit: "a", criteriaFreeze: "f", calibration: { file: "c" }, calibrationRuns: { snapshot: { file: "results/campaigns/x.calibration-runs.json" } }, remeasured: [] as unknown[] };
  const check = (changed: string[], head: Json, base: Json | undefined) =>
    campaignsToCheck(changed, ["results/campaigns/x.json"], () => head, () => base);

  it("are those it adds, or whose calibration or snapshot it changes", () => {
    expect(check(["results/campaigns/x.json"], campaign, undefined)).toEqual(["results/campaigns/x.json"]);
    expect(check(["results/campaigns/x.json"], campaign, { ...campaign, calibration: { file: "d" } })).toEqual(["results/campaigns/x.json"]);
    expect(check(["results/campaigns/x.calibration-runs.json"], campaign, campaign)).toEqual(["results/campaigns/x.json"]);
  });

  // L'ancre de l'étalonnage d'une campagne avec G2 est G2 (#310,
  // calibrationFreeze) : le changer change les exécutions à confronter.
  it("are those whose second freeze changes (witness, Gemini review of #333)", () => {
    expect(check(["results/campaigns/x.json"], { ...campaign, secondFreeze: "g" }, campaign)).toEqual(["results/campaigns/x.json"]);
    expect(check(["results/campaigns/x.json"], { ...campaign, secondFreeze: "g" }, { ...campaign, secondFreeze: "h" })).toEqual(["results/campaigns/x.json"]);
  });

  // Passé 90 jours, l'API ne rend plus rien : le relevé versionné vaut.
  it("are not those whose other fields change, with the snapshot untouched", () => {
    expect(check(["results/campaigns/x.json"], { ...campaign, remeasured: [1] }, campaign)).toEqual([]);
  });

  it("never include a campaign/1", () => {
    expect(check(["results/campaigns/x.json"], { format: "campaign/1" }, undefined)).toEqual([]);
  });

  it("refuse a snapshot no campaign cites", () => {
    expect(() => check(["results/campaigns/y.calibration-runs.json"], campaign, campaign)).toThrow("cited by no campaign");
  });
});

describe("the files a pull request changes", () => {
  it("include a name Git would quote, and a file turned into a symbolic link", () => {
    const root = mkdtempSync(join(tmpdir(), "campaign-diff-"));
    const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
    try {
      git("init", "-q");
      mkdirSync(join(root, "results/campaigns"), { recursive: true });
      writeFileSync(join(root, "results/campaigns/x.json"), "{}");
      git("add", "-A");
      git("commit", "-q", "-m", "base");
      const base = git("rev-parse", "HEAD");
      writeFileSync(join(root, "results/campaigns/référence.json"), "{}");
      rmSync(join(root, "results/campaigns/x.json"));
      symlinkSync("référence.json", join(root, "results/campaigns/x.json"));
      git("add", "-A");
      git("commit", "-q", "-m", "head");

      expect(changedPaths(root, base, git("rev-parse", "HEAD"), ["results/campaigns/"]).toSorted()).toEqual(["results/campaigns/référence.json", "results/campaigns/x.json"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("waiting for the run of the pull request (C1)", () => {
  const head = "629b5ea59d96bfbff429df881bd2f3338a56c8b4";
  const page = (status: string) => api((path, body) => (path.endsWith("page=1") ? { ...body, workflow_runs: body.workflow_runs.map((run: Json) => (run.head_sha === head ? { ...run, status } : run)) } : body));

  it("ends when it is listed and every run is completed", async () => {
    await expect(awaitHeadRun(api(), REPOSITORY, head, { tries: 1, pause: async () => {} })).resolves.toBeUndefined();
  });

  it.each([
    ["still in progress", page("in_progress"), head],
    ["never listed", api(), "0".repeat(40)],
  ])("fails when it is %s", async (_label, given, sha) => {
    await expect(awaitHeadRun(given, REPOSITORY, sha, { tries: 2, pause: async () => {} })).rejects.toThrow("not completed");
  });
});

// Le job de campaign-provenance.yml n'installe aucune dépendance : tout ce que
// le script importe à l'exécution vient de Node ou du dépôt.
describe("the script of the workflow", () => {
  it("imports no package, directly or through the modules it loads", () => {
    const packages: string[] = [];
    const seen = new Set<string>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      // Les imports et réexports qui restent à l'exécution : pas `import type`.
      for (const [, specifier] of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(?!type\s)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)) {
        if (specifier!.startsWith(".")) walk(resolve(dirname(file), specifier!));
        else if (!specifier!.startsWith("node:")) packages.push(`${specifier} (${file})`);
      }
    };
    walk(join(ROOT, "scripts/check-campaign-provenance.ts"));

    expect(seen.size).toBeGreaterThan(4);
    expect(packages).toEqual([]);
  });
});
