// Les relevés de conditions refusés, sur un vrai dépôt Git et un faux `gh`
// (#312, spec 07 ; revue de conception, cas 5, 8 et 9) : la branche du refus
// part d'origin/main sans toucher à l'arbre de travail ; une PR non fusionnée
// bloque, fermée comprise ; GitHub muet refuse ; un refus resté sur la machine
// bloque aussi.
//
// Le relevé est copié de tests/fixtures/conditions/claude-code-framed.json :
// provenance d'un lancement cadré joué le 23/12 au commit 7abd0160 sur le vrai
// Docker, outil remplacé par `true` et journaux de passerelle de
// claude-code-without-framing/run-02. Les relevés de lancement sont ceux de ce
// run et d'une vraie interruption ; seuls les champs dits par les tests changent.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ROOT } from "../../../shared/root.ts";
import { refusalHistory } from "../../../runner/agent-run/refusals.ts";

let dir: string;
let root: string;
let pulls: string;
let state: string;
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
const setPulls = (list: { headRefName: string; state: string; baseRefName?: string }[]) => writeFileSync(pulls, JSON.stringify(list.map((pull) => ({ baseRefName: "main", ...pull }))));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mb-refusals-"));
  root = join(dir, "repo");
  pulls = join(dir, "pulls.json");
  state = join(dir, "state");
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
const real = (path: string) => readFileSync(join(ROOT, path), "utf8");
const readingText = (outcome: string) => JSON.stringify({ ...JSON.parse(real("tests/fixtures/conditions/claude-code-framed.json")), outcome });
const DEVIATION = readingText("deviation");
const UNVERIFIED = readingText("unverified");
const record = (change: object) => JSON.stringify({ ...JSON.parse(real("candidates/claude-code-without-framing/run-02/provenance/agent-run.json")), ...change });
const FRAMED = { conditions: { file: "conditions.json", digest: "sha256:x" } };
const refusal = (branch = "conditions/claude-code-with-framing-20261223T100000Z") => ({ branch, title: "Reading refused", body: "Why", files: { [READING]: DEVIATION } });

describe("the publication of a refused reading", () => {
  it("commits the files alone on a branch from origin/main, pushes it and opens its PR, the tree and the branch untouched", () => {
    git(root, "switch", "--quiet", "--create", "work");
    put("b.txt", "b\n");
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "work");
    const head = git(root, "rev-parse", "HEAD");
    refusalHistory(root, state).publish(refusal());
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "branch", "--show-current")).toBe("work");
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(existsSync(join(root, READING))).toBe(false);
    const remote = "refs/heads/conditions/claude-code-with-framing-20261223T100000Z";
    expect(git(join(dir, "origin.git"), "diff", "--name-only", "main", remote)).toBe(READING);
    expect(git(join(dir, "origin.git"), "show", `${remote}:${READING}`)).toBe(DEVIATION);
    expect(readFileSync(join(dir, "gh.log"), "utf8")).toContain("pr create --base main --head conditions/claude-code-with-framing-20261223T100000Z --title Reading refused");
  });

  it("leaves the local branch when the push fails: the refusal still blocks (witness)", () => {
    const history = refusalHistory(root, state);
    writeFileSync(join(dir, "origin.git/hooks/pre-receive"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(dir, "origin.git/hooks/pre-receive"), 0o755);
    expect(() => history.publish(refusal())).toThrow("push");
    expect(history.pending()).toEqual(["conditions/claude-code-with-framing-20261223T100000Z"]);
  });
});

describe("the refusals that block", () => {
  const BRANCH = "conditions/claude-code-with-framing-20261223T100000Z";

  it("are none without a branch nor a PR", () => {
    expect(refusalHistory(root, state).pending()).toEqual([]);
  });

  it.each([
    ["without a PR", [], [BRANCH]],
    ["with an open PR", [{ headRefName: BRANCH, state: "OPEN" }], [BRANCH]],
    ["with a PR closed without merge", [{ headRefName: BRANCH, state: "CLOSED" }], [BRANCH]],
    ["with a merged PR", [{ headRefName: BRANCH, state: "MERGED" }], []],
  ])("a branch %s", (_, list, blocking) => {
    refusalHistory(root, state).publish(refusal());
    setPulls(list);
    if (blocking.length === 0) git(root, "push", "--quiet", "origin", `${BRANCH}:main`);
    expect(refusalHistory(root, state).pending()).toEqual(blocking);
  });

  it("a branch on the remote alone, and a closed PR whose branch is gone (witnesses)", () => {
    git(root, "push", "--quiet", "origin", "HEAD:refs/heads/conditions/x-1");
    setPulls([{ headRefName: "conditions/y-2", state: "CLOSED" }, { headRefName: "feat/other", state: "OPEN" }]);
    expect(refusalHistory(root, state).pending()).toEqual(["conditions/x-1", "conditions/y-2"]);
  });

  it("a branch whose pull request is merged into another branch than main (review of #337, witness)", () => {
    refusalHistory(root, state).publish(refusal());
    rmSync(state, { recursive: true });
    setPulls([{ headRefName: BRANCH, state: "MERGED", baseRefName: "feat/other" }]);
    expect(refusalHistory(root, state).pending()).toEqual([BRANCH]);
    expect(readFileSync(join(dir, "gh.log"), "utf8")).toContain("--json headRefName,baseRefName,state");
  });

  it("are not the other files of the state folder, a .DS_Store included (review of #337)", () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, ".DS_Store"), "\0\0\0\u0001Bud1");
    expect(refusalHistory(root, state).pending()).toEqual([]);
    refusalHistory(root, state).publish(refusal());
    expect(refusalHistory(root, state).pending()).toEqual([BRANCH]);
    // Un refus illisible ne passe pas pour absent (témoin).
    writeFileSync(join(state, "conditions-x-1.json"), "{");
    expect(() => refusalHistory(root, state).pending()).toThrow();
  });

  it("throws when GitHub does not answer", () => {
    writeFileSync(join(dir, "down"), "");
    expect(() => refusalHistory(root, state).pending()).toThrow("could not resolve host");
  });
});

describe("the history of origin/main", () => {
  it("gives the refused readings of counted and control launches, never the conforming one of a run, even when the local tree lacks them", () => {
    const start = git(root, "rev-parse", "HEAD");
    put(READING, DEVIATION);
    put(READING.replace("conditions.json", "probe-gateway.jsonl"), "probe\n");
    put("fixtures/control-runs/claude-code-framed/conditions/20261223T110000Z/conditions.json", UNVERIFIED);
    put("fixtures/control-runs/claude-code-framed/20261223T120000Z/provenance/conditions.json", readingText("conforming"));
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "readings");
    git(root, "push", "--quiet");
    git(root, "switch", "--quiet", "--detach", start);
    expect(refusalHistory(root, state).readings()).toEqual([
      { path: "fixtures/control-runs/claude-code-framed/conditions/20261223T110000Z/conditions.json", text: UNVERIFIED },
      { path: READING, text: DEVIATION, probeGateway: "probe\n" },
    ]);
  });

  it("gives the framed runs and stops that show a deviation, on any branch, pushed or not (case 5 and review of #312, witnesses)", () => {
    const paths = {
      run: "candidates/x-with-framing/run-01",
      stop: "results/interruptions/x-with-framing/run-02",
      control: "fixtures/control-runs/x-framed/20261223T100000Z",
      controlStop: "fixtures/control-runs/x-framed/interruptions/20261223T110000Z",
    };
    const branch = (name: string, file: string, change: object) => {
      git(root, "switch", "--quiet", "--create", name, "main");
      put(file, record(change));
      git(root, "add", "-A");
      git(root, "commit", "--quiet", "-m", name);
      git(root, "switch", "--quiet", "main");
    };
    const substituted = { outcome: { kind: "substituted", models: ["x"] } };
    branch("agent-run/x-with-framing/run-01", `${paths.run}/provenance/agent-run.json`, { ...FRAMED, ...substituted });
    git(root, "push", "--quiet", "origin", "agent-run/x-with-framing/run-01");
    git(root, "branch", "--quiet", "-D", "agent-run/x-with-framing/run-01");
    branch("stop", `${paths.stop}/interruption.json`, { ...FRAMED, deviation: { models: ["x"] } });
    branch("control", `${paths.control}/provenance/agent-run.json`, { ...FRAMED, ...substituted });
    branch("control-stop", `${paths.controlStop}/interruption.json`, { ...FRAMED, deviation: { toolVersion: "2.1.333" } });
    // Ni un run cadré conforme, ni une substitution sans cadrage.
    branch("conforming", "candidates/x-with-framing/run-03/provenance/agent-run.json", FRAMED);
    branch("plain", "candidates/x-without-framing/run-01/provenance/agent-run.json", substituted);
    expect(refusalHistory(root, state).deviations()).toEqual(Object.values(paths).toSorted());
  });
});

describe("a refusal that exists only on the machine", () => {
  const LOCAL = "conditions/claude-code-with-framing-20261223T100000Z";

  it("blocks when Git fails before the branch, until its reading is on main (witness)", () => {
    const history = refusalHistory(root, state);
    git(root, "update-ref", "-d", "refs/remotes/origin/main");
    expect(() => history.publish(refusal())).toThrow("rev-parse");
    git(root, "fetch", "--quiet", "origin");
    expect(git(root, "branch", "--list", "conditions/*")).toBe("");
    expect(history.pending()).toEqual([LOCAL]);
    put(READING, DEVIATION);
    git(root, "add", "-A");
    git(root, "commit", "--quiet", "-m", "by hand");
    git(root, "push", "--quiet");
    expect(history.pending()).toEqual([]);
  });

  it("still blocks once its branch and its pull request are gone (witness)", () => {
    const history = refusalHistory(root, state);
    history.publish(refusal());
    git(root, "push", "--quiet", "origin", "--delete", LOCAL);
    git(root, "branch", "--quiet", "-D", LOCAL);
    expect(history.pending()).toEqual([LOCAL]);
  });
});
