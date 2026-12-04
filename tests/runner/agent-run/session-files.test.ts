// Fichiers de session copiés d'un conteneur (#236, revue de spec) : l'agent
// les écrit, le banc n'en lit que des fichiers ordinaires, de taille bornée.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readSessionFiles } from "../../../runner/agent-run/session-files.ts";

const root = mkdtempSync(join(tmpdir(), "mb-session-files-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "tree/2026/12"), { recursive: true });
writeFileSync(join(root, "outside.jsonl"), "SECRET OF THE HOST\n");
writeFileSync(join(root, "tree/2026/12/b.jsonl"), "second\n");
writeFileSync(join(root, "tree/2026/a.jsonl"), "first\n");
mkdirSync(join(root, "tree/trap.jsonl"));
symlinkSync(join(root, "outside.jsonl"), join(root, "tree/link.jsonl"));
symlinkSync(root, join(root, "tree/folder-link"));
symlinkSync("/dev/zero", join(root, "tree/zero.jsonl"));

describe("the session files of an agent", () => {
  it("are the regular .jsonl files of the folder, never what a link leads to", () => {
    expect(readSessionFiles(join(root, "tree"))).toBe("second\nfirst\n");
  });

  it("stop at the size the bench reads", () => {
    expect(readSessionFiles(join(root, "tree"), 7)).toBe("second\n");
  });

  it("are absent without any", () => {
    expect(readSessionFiles(join(root, "tree/trap.jsonl"))).toBeUndefined();
  });
});
