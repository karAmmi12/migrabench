// Les fichiers que gèle G2 et que le score lit : le kit de la campagne
// (prompts/framing/campaign.json) et la liste des mesures exemptées
// (prompts/framing/exempted-measures.json). Ils se lisent au commit de G2,
// jamais dans l'arbre de travail ; toute différence à HEAD ou dans l'arbre
// est refusée (relecture Gemini de #333, bloquant 1). Dépôt jetable.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { frozenFile } from "../../score/freeze-git.ts";

describe("a file frozen by the second freeze, on a throwaway repository", () => {
  const root = mkdtempSync(join(tmpdir(), "frozen-file-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { encoding: "utf8" }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const PATH = "prompts/framing/campaign.json";
  git("init", "-q");
  write(PATH, "kit at G2\n");
  git("add", "-A");
  git("commit", "-q", "-m", "G2");
  const g2 = git("rev-parse", "HEAD");
  write("README.md", "later\n");
  git("add", "-A");
  git("commit", "-q", "-m", "later");

  it("is read at the commit of G2, the same at HEAD and in the tree", () => {
    expect(frozenFile(root, g2, PATH)).toBe("kit at G2\n");
  });

  it("refuses a file absent at G2 (witness)", () => {
    expect(() => frozenFile(root, g2, "prompts/framing/exempted-measures.json")).toThrow(`prompts/framing/exempted-measures.json is not in the second freeze ${g2}`);
  });

  it("refuses a file changed in the tree after G2 (witness)", () => {
    write(PATH, "kit changed\n");
    try {
      expect(() => frozenFile(root, g2, PATH)).toThrow(`${PATH} differs from its version at the second freeze ${g2}`);
    } finally {
      git("checkout", "--", PATH);
    }
  });

  it("refuses a file changed and committed after G2, even changed back in the tree (witness)", () => {
    write(PATH, "kit changed\n");
    git("commit", "-q", "-am", "change");
    write(PATH, "kit at G2\n");
    try {
      expect(() => frozenFile(root, g2, PATH)).toThrow(`${PATH} differs from its version at the second freeze ${g2}`);
    } finally {
      git("commit", "-q", "-am", "back");
    }
  });
});
