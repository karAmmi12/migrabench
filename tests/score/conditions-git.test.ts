// Les relevés refusés de results/conditions/<configuration>/, lus au commit
// qui les ajoute, comme les relevés d'interruption, avec les commits qui les
// touchent ensuite et les fichiers supprimés (relecture Gemini de #333,
// bloquant 2). Dépôt jetable.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { conditionsReadings, deletedConditions } from "../../score/configuration-git.ts";

describe("the Git reader of the refused readings, on a throwaway repository", () => {
  const root = mkdtempSync(join(tmpdir(), "conditions-git-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const ID = "claude-code-with-framing";
  const FOLDER = `results/conditions/${ID}/20261220T100000Z`;
  git("init", "-q");
  write(`${FOLDER}/conditions.json`, "added\n");
  write(`${FOLDER}/probe-gateway.jsonl`, "probe\n");
  git("add", "-A");
  git("commit", "-q", "-m", "reading");
  const added = git("rev-parse", "HEAD");

  it("reads each reading at the commit that adds it, with no later commit", () => {
    expect(conditionsReadings(root, ID)).toEqual([{ path: FOLDER, addedIn: added, rewrittenIn: [], files: { "conditions.json": "added\n", "probe-gateway.jsonl": "probe\n" } }]);
    expect(deletedConditions(root)).toEqual([]);
  });

  it("gives the commits that rewrite a reading, and reads it as added (witness)", () => {
    write(`${FOLDER}/conditions.json`, "rewritten\n");
    git("commit", "-q", "-am", "rewrite");
    const rewrite = git("rev-parse", "HEAD");
    expect(conditionsReadings(root, ID)).toEqual([{ path: FOLDER, addedIn: added, rewrittenIn: [rewrite], files: { "conditions.json": "added\n", "probe-gateway.jsonl": "probe\n" } }]);
  });

  it("gives the files the history deletes, a whole folder included (witness)", () => {
    write(`results/conditions/${ID}/20261221T100000Z/conditions.json`, "other\n");
    git("add", "-A");
    git("commit", "-q", "-m", "other");
    git("rm", "-q", "-r", `results/conditions/${ID}/20261221T100000Z`);
    git("commit", "-q", "-m", "delete");
    expect(deletedConditions(root)).toEqual([`results/conditions/${ID}/20261221T100000Z/conditions.json`]);
  });
});
