// Workflow de mise en ligne (#243 ; spec de l'étape 6, « GitHub Pages ») :
// seulement site/, depuis main, jamais depuis une pull request, avec trois
// permissions et rien d'autre. La dépublication est écrite avant.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const code = (text: string) => text.split("\n").filter((line) => !/^\s*(#|$)/.test(line)).map((line) => line.replace(/\s+#.*$/, "")).join("\n");

// Bloc d'une clé de premier niveau, sans commentaire ni ligne vide.
function block(text: string, key: string): string {
  const lines = code(text).split("\n");
  const start = lines.indexOf(`${key}:`);
  if (start === -1) throw new Error(`No ${key}: block`);
  const end = lines.findIndex((line, index) => index > start && /^\S/.test(line));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

describe("pages workflow", () => {
  const workflow = () => read(".github/workflows/pages.yml");

  it("starts only on a push to main that touches site/, or by hand", () => {
    expect(block(workflow(), "on")).toBe(["  push:", "    branches: [main]", '    paths: ["site/**"]', "  workflow_dispatch:"].join("\n"));
  });

  it("has three permissions, declared once", () => {
    expect(block(workflow(), "permissions")).toBe(["  contents: read", "  pages: write", "  id-token: write"].join("\n"));
    expect(code(workflow()).match(/permissions:/g)).toHaveLength(1);
  });

  // workflow_dispatch peut viser n'importe quelle branche.
  it("has one job, which refuses any ref other than main", () => {
    const jobs = block(workflow(), "jobs");
    expect(jobs.match(/^ {2}\S+:$/gm)).toEqual(["  deploy:"]);
    expect(jobs).toContain("\n    if: github.ref == 'refs/heads/main'\n");
  });

  it("uploads site/ and nothing else, without any command", () => {
    const jobs = block(workflow(), "jobs");
    expect(jobs.match(/^ +path: .*$/gm)).toEqual(["          path: site"]);
    expect(jobs).not.toMatch(/\brun:/);
  });

  it("is the only workflow that can write to Pages", () => {
    const directory = ".github/workflows/";
    const writers = readdirSync(new URL(directory, root)).filter((name) => /pages: write|write-all|deploy-pages/.test(code(read(directory + name))));
    expect(writers).toEqual(["pages.yml"]);
  });
});

describe("unpublishing procedure", () => {
  it("is in the contribution guide: stop the workflow, unpublish, and what stays", () => {
    const guide = read("CONTRIBUTING.md");
    expect(guide).toContain("gh workflow disable pages.yml");
    expect(guide).toContain("Unpublish site");
    for (const left of ["copies déjà faites", "moteurs de recherche", "historique public du dépôt"]) expect(guide).toContain(left);
  });
});
