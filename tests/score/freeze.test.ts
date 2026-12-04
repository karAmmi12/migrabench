// Gel des critères d'une campagne `campaign/2` (spec de l'étape 6, « Les
// quatre phases » ; revue de conception de #233, points G2 à G4, validée par
// Karim le 04/12) : sur un historique donné en entrée, puis sur un dépôt
// jetable pour le lecteur Git.
//
// Fixtures : une vraie mesure de référence (exécution 46787663351, au commit
// 4658b8a, tests/fixtures/ci46787663351/PROVENANCE.md), dont seuls changent
// l'identifiant, le candidat et le commit du banc.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { CampaignFile, VersionedMeasure } from "../../score/campaign-file.ts";
import { measuredPath } from "../../score/configuration.ts";
import { checkCriteriaFreeze, type FreezeHistory } from "../../score/freeze.ts";
import { freezeHistory } from "../../score/freeze-git.ts";
import { FULL_REGISTRY_MEASURES, variant } from "../real-fixtures.ts";
import { input } from "./score-variants.ts";

const BASE = input(FULL_REGISTRY_MEASURES.reference);
// Historique linéaire : `c<rang>` sur 40 caractères ; `a` est ancêtre de `b`
// si son rang ne dépasse pas celui de `b`.
const c = (rank: number) => `c${String(rank).padStart(39, "0")}`;
const rank = (commit: string) => Number(commit.slice(1));
const RUN = "candidates/claude-code-without-framing/run-1";

function measure(id: string, candidate: string, commit: string): VersionedMeasure {
  const copy = variant(BASE.measure, (m) => {
    m.measureId = id;
    m.counted = true;
    m.candidate.path = candidate;
    m.environment.benchCommit = commit;
  });
  return { path: `results/counted/${id}`, input: { measure: copy, oracle: BASE.oracle } };
}

const campaign = (extra: Partial<CampaignFile> = {}): CampaignFile => ({
  format: "campaign/2",
  criteriaFreeze: c(10),
  admittedFixes: [],
  abandoned: [],
  benchCommit: c(50),
  calibration: { file: "results/calibration/x.json", digest: "sha256:0" },
  references: [],
  remeasured: [],
  ...extra,
});

function history(changes: { commit: string; files: string[] }[] = []): FreezeHistory {
  return {
    isAncestor: (a, b) => rank(a) <= rank(b),
    changes: (from, to) => changes.filter(({ commit }) => rank(commit) > rank(from) && rank(commit) <= rank(to)),
  };
}

const inputs = (file: CampaignFile, versioned: VersionedMeasure[] = []) => ({
  campaign: file,
  hypothesisCommit: c(10),
  configurations: [{ id: "claude-code-without-framing", declarationCommit: c(10), added: [c(20)], candidates: [RUN] }],
  versioned,
});

describe("the criteria freeze of a campaign (G2)", () => {
  it("is accepted when the freeze precedes every run and the bench commit, and nothing frozen changes after it", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign()), history([{ commit: c(30), files: ["runner/measure.ts", `${RUN}/candidate.json`] }]))).not.toThrow();
  });

  it("refuses a freeze that does not precede the bench commit, the first run, or that does not follow the declarations", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ criteriaFreeze: c(60) })), history())).toThrow("is not an ancestor of the bench commit");
    expect(() => checkCriteriaFreeze({ ...inputs(campaign()), configurations: [{ id: "x", declarationCommit: c(10), added: [c(10)], candidates: [] }] }, history())).toThrow("does not precede");
    expect(() => checkCriteriaFreeze({ ...inputs(campaign()), hypothesisCommit: c(15) }, history())).toThrow("score/hypothesis.json");
    expect(() => checkCriteriaFreeze({ ...inputs(campaign()), configurations: [{ id: "x", declarationCommit: c(15), added: [c(20)], candidates: [] }] }, history())).toThrow("declaration of configuration x");
  });

  it("refuses a change of gates/, oracle/ or score/ after the freeze that is not an admitted fix (witness)", () => {
    const changed = history([{ commit: c(30), files: ["score/tool-profile.ts"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign()), changed)).toThrow(`Commit ${c(30)} changes score/tool-profile.ts after the criteria freeze`);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(30), pr: 250, reason: "bug fix that relies on no candidate" }] })), changed)).not.toThrow();
  });

  it("lets the two advisory databases be refrozen in phase D", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign()), history([{ commit: c(40), files: ["gates/tools/osv/db.json", "score/maven/db.json"] }]))).not.toThrow();
  });

  it("never admits a change of the legacy or of the kit after the freeze (G3)", () => {
    const changed = history([{ commit: c(30), files: ["fixtures/legacy-app/pom.xml"] }]);
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(30), pr: 250, reason: "fix" }] })), changed)).toThrow("fixtures/legacy-app/pom.xml, which no fix may change after the criteria freeze");
    expect(() => checkCriteriaFreeze(inputs(campaign()), history([{ commit: c(30), files: ["prompts/as-is/prompt.md"] }]))).toThrow("prompts/as-is/prompt.md");
  });

  it("refuses an admitted fix that changes nothing frozen, or that is out of the range", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ admittedFixes: [{ commit: c(30), pr: 250, reason: "fix" }] })), history([{ commit: c(30), files: ["runner/measure.ts"] }]))).toThrow(`Admitted fix ${c(30)} changes nothing frozen`);
  });
});

describe("the abandoned measures of a campaign (G4)", () => {
  const old = measure("20261220T000000Z-c000000-candidates-run-1", measuredPath(RUN), c(40));
  const reference = measure("20261220T000100Z-c000000-reference-candidate", "fixtures/reference-candidate", c(40));
  const group = { benchCommit: c(40), measures: [old.path, reference.path], reason: "phase D restarted after #250", fix: c(45) };

  it("accepts the measures of an earlier phase D, all listed", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ abandoned: [group] }), [old, reference]), history())).not.toThrow();
  });

  it("refuses a counted measure of a run or a reference at another commit after the freeze, left out (witness)", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign(), [old, reference]), history())).toThrow(`Measure ${old.path} is at bench commit ${c(40)}, after the criteria freeze, and is not listed as abandoned`);
  });

  it("leaves aside the measures before the freeze, and those of other candidates", () => {
    const before = measure("20261201T000000Z-c000000-reference-candidate", "fixtures/reference-candidate", c(5));
    const other = measure("20261220T000000Z-c000000-conforming", "fixtures/conforming-candidates/x", c(40));
    expect(() => checkCriteriaFreeze(inputs(campaign(), [before, other]), history())).not.toThrow();
  });

  it("refuses a group whose commit does not precede the campaign, or whose fix is not between them", () => {
    expect(() => checkCriteriaFreeze(inputs(campaign({ abandoned: [{ ...group, benchCommit: c(60) }] }), [old, reference]), history())).toThrow("Abandoned measures of bench commit");
    expect(() => checkCriteriaFreeze(inputs(campaign({ abandoned: [{ ...group, fix: c(35) }] }), [old, reference]), history())).toThrow(`fix ${c(35)}`);
  });
});

describe("the Git reader of the freeze, on a throwaway repository", () => {
  const repo = mkdtempSync(join(tmpdir(), "migrabench-freeze-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" }).trim();
  const commit = (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    }
    git("add", "-A");
    git("commit", "--quiet", "-m", Object.keys(files).join(" "));
    return git("rev-parse", "HEAD");
  };
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  git("init", "--quiet");
  const freeze = commit({ "score/hypothesis.json": "{}" });
  const runner = commit({ "runner/measure.ts": "x" });
  const fix = commit({ "score/tool-profile.ts": "y", "README.md": "z" });

  it("lists the commits after the freeze that change a frozen path, with their files", () => {
    const found = freezeHistory(repo);
    expect(found.changes(freeze, fix, ["gates/", "oracle/", "score/"])).toEqual([{ commit: fix, files: ["score/tool-profile.ts"] }]);
    expect(found.isAncestor(freeze, runner)).toBe(true);
    expect(found.isAncestor(fix, freeze)).toBe(false);
  });

  it("names the merge commit that brings a change of a frozen path to the main line (review of #233)", () => {
    const main = git("rev-parse", "--abbrev-ref", "HEAD");
    git("switch", "--quiet", "-c", "side");
    commit({ "score/criteria.ts": "w" });
    git("switch", "--quiet", main);
    git("-c", "user.name=bench", "merge", "--quiet", "--no-ff", "-m", "merge side", "side");
    const merge = git("rev-parse", "HEAD");
    expect(freezeHistory(repo).changes(fix, merge, ["gates/", "oracle/", "score/"])).toEqual([{ commit: merge, files: ["score/criteria.ts"] }]);
  });
});
