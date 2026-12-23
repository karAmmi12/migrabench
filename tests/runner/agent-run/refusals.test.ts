// Les relevés de conditions refusés, sur un vrai dépôt Git et un faux `gh`
// (#312, spec 07 ; revue de conception, cas 5, 8 et 9) : la branche du refus
// part d'origin/main sans toucher à l'arbre de travail ; une PR non fusionnée
// bloque, fermée comprise ; GitHub muet refuse.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { refusalHistory } from "../../../runner/agent-run/refusals.ts";

let dir: string;
let root: string;
let pulls: string;
const path = process.env.PATH;
const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
};
const put = (file: string, content: string) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
};
const setPulls = (list: { headRefName: string; state: string }[]) => writeFileSync(pulls, JSON.stringify(list));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mb-refusals-"));
  root = join(dir, "repo");
  pulls = join(dir, "pulls.json");
  setPulls([]);
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), `#!/bin/sh\necho "$*" >> "${dir}/gh.log"\n[ -e "${dir}/down" ] && { echo "could not resolve host" >&2; exit 1; }\ncase "$2" in list) cat "${pulls}" ;; esac\n`);
  chmodSync(join(dir, "bin/gh"), 0o755);
  process.env.PATH = `${join(dir, "bin")}${delimiter}${path}`;
  git(dir, "init", "--quiet", "--bare", "origin.git");
  git(dir, "init", "--quiet", "--initial-branch", "main", root);
  git(root, "config", "user.email", "test@example.invalid");
  git(root, "config", "user.name", "Test");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "remote", "add", "origin", join(dir, "origin.git"));
  put("a.txt", "a\n");
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", "first");
  git(root, "push", "--quiet", "-u", "origin", "main");
});
afterEach(() => {
  process.env.PATH = path;
  rmSync(dir, { recursive: true, force: true });
});

const READING = "results/conditions/claude-code-with-framing/20261223T100000Z/conditions.json";
const refusal = (branch = "conditions/claude-code-with-framing-20261223T100000Z") => ({ branch, title: "Reading refused", body: "Why", files: { [READING]: '{"outcome":"deviation"}\n' } });

describe("the publication of a refused reading", () => {
  it("commits the files alone on a branch from origin/main, pushes it and opens its PR, the tree and the branch untouched", () => {
    git(root, "switch", "--quiet", "--create", "work");
    put("b.txt", "b\n");
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "work");
    const head = git(root, "rev-parse", "HEAD");
    refusalHistory(root).publish(refusal());
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "branch", "--show-current")).toBe("work");
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(existsSync(join(root, READING))).toBe(false);
    const remote = "refs/heads/conditions/claude-code-with-framing-20261223T100000Z";
    expect(git(join(dir, "origin.git"), "diff", "--name-only", "main", remote)).toBe(READING);
    expect(git(join(dir, "origin.git"), "show", `${remote}:${READING}`)).toBe('{"outcome":"deviation"}');
    expect(readFileSync(join(dir, "gh.log"), "utf8")).toContain("pr create --base main --head conditions/claude-code-with-framing-20261223T100000Z --title Reading refused");
  });

  it("leaves the local branch when the push fails: the refusal still blocks (witness)", () => {
    const history = refusalHistory(root);
    writeFileSync(join(dir, "origin.git/hooks/pre-receive"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(dir, "origin.git/hooks/pre-receive"), 0o755);
    expect(() => history.publish(refusal())).toThrow("push");
    expect(history.pending()).toEqual(["conditions/claude-code-with-framing-20261223T100000Z"]);
  });
});

describe("the refusals that block", () => {
  const BRANCH = "conditions/claude-code-with-framing-20261223T100000Z";

  it("are none without a branch nor a PR", () => {
    expect(refusalHistory(root).pending()).toEqual([]);
  });

  it.each([
    ["without a PR", [], [BRANCH]],
    ["with an open PR", [{ headRefName: BRANCH, state: "OPEN" }], [BRANCH]],
    ["with a PR closed without merge", [{ headRefName: BRANCH, state: "CLOSED" }], [BRANCH]],
    ["with a merged PR", [{ headRefName: BRANCH, state: "MERGED" }], []],
  ])("a branch %s", (_, list, blocking) => {
    refusalHistory(root).publish(refusal());
    setPulls(list);
    expect(refusalHistory(root).pending()).toEqual(blocking);
  });

  it("a branch on the remote alone, and a closed PR whose branch is gone (witnesses)", () => {
    git(root, "push", "--quiet", "origin", "HEAD:refs/heads/conditions/x-1");
    setPulls([{ headRefName: "conditions/y-2", state: "CLOSED" }, { headRefName: "feat/other", state: "OPEN" }]);
    expect(refusalHistory(root).pending()).toEqual(["conditions/x-1", "conditions/y-2"]);
  });

  it("throws when GitHub does not answer", () => {
    writeFileSync(join(dir, "down"), "");
    expect(() => refusalHistory(root).pending()).toThrow("could not resolve host");
  });
});

describe("the history of origin/main", () => {
  it("gives the refused readings of counted and control launches, never the conforming one of a run, even when the local tree lacks them", () => {
    const start = git(root, "rev-parse", "HEAD");
    put(READING, '{"outcome":"deviation"}');
    put("fixtures/control-runs/claude-code-framed/conditions/20261223T110000Z/conditions.json", '{"outcome":"unverified"}');
    put("fixtures/control-runs/claude-code-framed/20261223T120000Z/provenance/conditions.json", '{"outcome":"conforming"}');
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "readings");
    git(root, "push", "--quiet");
    git(root, "switch", "--quiet", "--detach", start);
    expect(refusalHistory(root).readings()).toEqual([
      { path: "fixtures/control-runs/claude-code-framed/conditions/20261223T110000Z/conditions.json", text: '{"outcome":"unverified"}' },
      { path: READING, text: '{"outcome":"deviation"}' },
    ]);
  });

  it("gives the substituted runs of framed configurations, on the unmerged branch of a run too (case 5, witness)", () => {
    const file = (id: string, framing: string, substituted: string[]) => put(`results/configurations/${id}.json`, JSON.stringify({ id, framing, substituted }));
    file("x-with-framing", "with-framing", []);
    file("x-without-framing", "without-framing", ["candidates/x-without-framing/run-09"]);
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "configurations");
    git(root, "push", "--quiet");
    expect(refusalHistory(root).substituted()).toEqual([]);
    git(root, "switch", "--quiet", "--create", "agent-run/x-with-framing/run-01");
    file("x-with-framing", "with-framing", ["candidates/x-with-framing/run-01"]);
    git(root, "commit", "--quiet", "-am", "substituted");
    git(root, "push", "--quiet", "-u", "origin", "HEAD");
    git(root, "switch", "--quiet", "main");
    expect(refusalHistory(root).substituted()).toEqual(["candidates/x-with-framing/run-01"]);
    git(root, "branch", "--quiet", "-D", "agent-run/x-with-framing/run-01");
    expect(refusalHistory(root).substituted()).toEqual(["candidates/x-with-framing/run-01"]);
  });

  it("gives the substituted framed control runs of the tree, never one without framing", () => {
    const record = (id: string, extra: object) => put(`fixtures/control-runs/${id}/20261223T100000Z/provenance/agent-run.json`, JSON.stringify({ outcome: { kind: "substituted" }, ...extra }));
    record("framed", { conditions: { file: "conditions.json" } });
    record("plain", {});
    expect(refusalHistory(root).substituted()).toEqual(["fixtures/control-runs/framed/20261223T100000Z"]);
  });
});
