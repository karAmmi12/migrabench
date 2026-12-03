// Faits Git de la déclaration des indicateurs principaux (revue de
// conception de #202, points A3, D2 et D3) : lus sur l'historique réel du
// dépôt, ou sur un dépôt jetable pour les refus. En CI, le job des tests
// récupère l'historique complet (`fetch-depth: 0`, .github/workflows/tests.yml).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { declarationFacts } from "../../score/declaration-git.ts";

// Commits relevés sur `main` le 03/12 (git rev-parse) : 80d27da (#218)
// précède 7bccdfa (#220) ; cbaf6bd ajoute la sortie brute du candidat d'essai
// (#126), dont les commits suivants ne touchent que provenance/ ;
// f624e5e (#210) est le dernier commit de score/traps.json.
const BEFORE = "80d27dac4ccebd1330e789588f95760526e795a2";
const AFTER = "7bccdfa72be375514d36c977fe9d7e28a1e93563";
const TRIAL_RAW = "cbaf6bd4c38c29c5bb3f29c1ab6267faaf76d684";
const TRAPS_COMMIT = "f624e5e748dcb12e556652a7ccdecfa222f73d16";

describe("the Git facts of a declaration, on the history of the repository", () => {
  const facts = declarationFacts(ROOT, "score/traps.json");

  it("take the last commit that changed the file as its commit (D2)", () => {
    expect(facts.commit).toBe(TRAPS_COMMIT);
    expect(facts.file).toBe("score/traps.json");
  });

  it("tell whether a commit descends from the declaration commit (D3)", () => {
    expect(facts.descends(AFTER)).toBe(true);
    expect(facts.descends(TRAPS_COMMIT)).toBe(true);
    expect(facts.descends(BEFORE)).toBe(false);
  });

  it("refuse a commit unknown to the repository", () => {
    expect(() => facts.descends("1".repeat(40))).toThrow("Git cannot tell whether");
  });

  it("give the commit that adds a candidate and its corrections outside provenance/ (A3)", () => {
    expect(facts.candidateHistory("fixtures/trial-candidates/claude-code-20261126")).toEqual({ addedIn: TRIAL_RAW, corrections: [] });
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

  it("refuse a file changed since its commit", () => {
    writeFileSync(join(repo, "declaration.json"), '{"changed":true}\n');
    expect(() => declarationFacts(repo, "declaration.json")).toThrow("declaration.json differs from its last commit");
  });
});
