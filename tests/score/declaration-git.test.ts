// Faits Git de la déclaration des indicateurs principaux (revue de
// conception de #202, points A3, D2 et D3) : lus sur l'historique réel du
// dépôt, ou sur un dépôt jetable pour les refus. En CI, le job des tests
// récupère l'historique complet (`fetch-depth: 0`, .github/workflows/tests.yml).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { candidateHistory, declarationFacts } from "../../score/declaration-git.ts";

// Commits relevés sur `main` le 03/12 (git rev-parse, git log) : cbaf6bd
// (#126) ajoute la sortie brute du candidat d'essai, dont les commits
// suivants ne touchent que provenance/ ; c'est donc aussi le dernier commit
// de son candidate.json, qui ne change plus (le modifier serait une
// correction, ADR 0010). Son parent 2f457d7 le précède ; 7bccdfa (#220) en
// descend.
const TRIAL = "fixtures/trial-candidates/claude-code-20261126";
const DECLARED = `${TRIAL}/candidate/candidate.json`;
const TRIAL_RAW = "cbaf6bd4c38c29c5bb3f29c1ab6267faaf76d684";
const BEFORE = "2f457d7083894fedb744a80949703e1ed7e9ad3d";
const AFTER = "7bccdfa72be375514d36c977fe9d7e28a1e93563";

describe("the Git facts of a declaration, on the history of the repository", () => {
  const facts = declarationFacts(ROOT, DECLARED);

  it("take the last commit that changed the file as its commit (D2)", () => {
    expect(facts.commit).toBe(TRIAL_RAW);
    expect(facts.file).toBe(DECLARED);
  });

  it("tell whether a commit descends from the declaration commit (D3)", () => {
    expect(facts.descends(AFTER)).toBe(true);
    expect(facts.descends(TRIAL_RAW)).toBe(true);
    expect(facts.descends(BEFORE)).toBe(false);
  });

  it("refuse a commit unknown to the repository", () => {
    expect(() => facts.descends("1".repeat(40))).toThrow("Git cannot tell whether");
  });

  it("give the commit that adds a candidate and its corrections outside provenance/ (A3)", () => {
    expect(facts.candidateHistory(TRIAL)).toEqual({ addedIn: TRIAL_RAW, corrections: [] });
  });

  it("read the history of a candidate up to a given commit (#225)", () => {
    expect(candidateHistory(ROOT, TRIAL, AFTER)).toEqual({ addedIn: TRIAL_RAW, corrections: [] });
    expect(() => candidateHistory(ROOT, TRIAL, BEFORE)).toThrow(`Candidate ${TRIAL} has no commit`);
  });

  it("refuse a candidate that Git does not know", () => {
    expect(() => facts.candidateHistory("candidates/nobody/run-1")).toThrow("Candidate candidates/nobody/run-1 has no commit");
  });
});

describe("the Git facts of a declaration that is not frozen (D2)", () => {
  const repo = mkdtempSync(join(tmpdir(), "migrabench-declaration-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=bench", "-c", "user.email=bench@example.invalid", ...args], { encoding: "utf8" });
  git("init", "--quiet");
  writeFileSync(join(repo, "declaration.json"), "{}\n");
  writeFileSync(join(repo, "untracked.json"), "{}\n");
  git("add", "declaration.json");
  git("commit", "--quiet", "-m", "declare");
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it("refuse a file never committed", () => {
    expect(() => declarationFacts(repo, "untracked.json")).toThrow("untracked.json has no commit");
  });

  it("count a commit that changes a candidate outside provenance/ as a correction, and only that one (witness of A3)", () => {
    const candidate = "candidates/tool/run-1";
    mkdirSync(join(repo, candidate, "provenance"), { recursive: true });
    writeFileSync(join(repo, candidate, "app.ts"), "raw\n");
    git("add", candidate);
    git("commit", "--quiet", "-m", "raw output");
    const raw = git("rev-parse", "HEAD").trim();
    writeFileSync(join(repo, candidate, "provenance", "PROVENANCE.md"), "log\n");
    git("add", candidate);
    git("commit", "--quiet", "-m", "provenance");
    expect(declarationFacts(repo, "declaration.json").candidateHistory(candidate)).toEqual({ addedIn: raw, corrections: [] });

    writeFileSync(join(repo, candidate, "app.ts"), "corrected\n");
    git("add", candidate);
    git("commit", "--quiet", "-m", "human correction");
    const correction = git("rev-parse", "HEAD").trim();
    const facts = declarationFacts(repo, "declaration.json");
    expect(facts.candidateHistory(candidate)).toEqual({ addedIn: raw, corrections: [correction] });
    // La déclaration précède ces commits.
    expect(facts.descends(correction)).toBe(true);
  });

  it("count the commit that moves a candidate in from elsewhere as a correction (spec review)", () => {
    const from = "candidates/other/run-9";
    const to = "candidates/tool/run-2";
    mkdirSync(join(repo, from), { recursive: true });
    writeFileSync(join(repo, from, "main.ts"), "a raw output long enough for rename detection\n");
    git("add", from);
    git("commit", "--quiet", "-m", "raw output elsewhere");
    git("mv", "candidates/other", "candidates/moved");
    mkdirSync(join(repo, "candidates/tool"), { recursive: true });
    git("mv", "candidates/moved/run-9", to);
    git("commit", "--quiet", "-m", "move the run");
    const move = git("rev-parse", "HEAD").trim();
    const facts = declarationFacts(repo, "declaration.json");
    expect(facts.candidateHistory(to)).toEqual({ addedIn: move, corrections: [move] });
    expect(facts.candidates).toEqual(["candidates/tool/run-1", "candidates/tool/run-2"]);
    expect(facts.declared).toEqual({});
  });

  it("refuse a file changed since its commit", () => {
    writeFileSync(join(repo, "declaration.json"), '{"changed":true}\n');
    expect(() => declarationFacts(repo, "declaration.json")).toThrow("declaration.json differs from its last commit");
  });
});
