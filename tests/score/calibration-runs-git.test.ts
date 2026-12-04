// Faits Git des exécutions d'étalonnage (#249, D1, D2), sur un dépôt jetable.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { calibrationFacts } from "../../score/calibration-runs-git.ts";

const root = mkdtempSync(join(tmpdir(), "calibration-facts-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-10T10:00:00+01:00" } }).trim();
function commit(path: string, text: string): string {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", path);
  return git("rev-parse", "HEAD");
}
git("init", "-q");
const first = commit("runner/measure.ts", "1");
const docs = commit("docs/a.md", "a");
const changed = commit("runner/measure.ts", "2");
const facts = calibrationFacts(root, { freeze: docs, benchCommit: changed });

describe("the Git facts of the calibration runs", () => {
  it("date the freeze by its commit", () => {
    expect(Date.parse(facts.frozenAt)).toBe(Date.parse("2026-12-10T09:00:00Z"));
  });

  it("compare the calibration inputs of a commit with those of the bench commit", () => {
    expect(facts.sameInputs(changed, ["runner/"])).toBe(true);
    expect(facts.sameInputs(docs, ["runner/"])).toBe(false);
    expect(facts.sameInputs(docs, ["score/"])).toBe(true);
  });

  it("refuse a commit that is not in the history, and an empty list of paths", () => {
    expect(() => facts.sameInputs("0".repeat(40), ["runner/"])).toThrow("cannot compare");
    expect(() => facts.sameInputs(docs, [])).toThrow("without input paths");
  });

  it("say whether a commit descends from a fix", () => {
    expect(facts.descendsFrom(changed, first)).toBe(true);
    expect(facts.descendsFrom(first, changed)).toBe(false);
  });
});
