// Contexte de construction de la pile fournie (#311, spec 07, « Construction
// isolée ») : un dossier temporaire, jamais la racine du dépôt, qui ne contient
// que la copie expurgée, les comptes de la pile, le service d'archivage et les
// fichiers de construction. Aucune valeur de la mesure n'y entre.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContext, writeContext } from "../../runner/provided-stack/context.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { expurgate, readLegacyFiles } from "../../scripts/legacy-copy.ts";
import { parseUsers } from "../../scripts/users.ts";
import { readBenchEnv, ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const copy = expurgate(readLegacyFiles(ROOT));
const context = () => buildContext(ROOT, stack, copy);
const file = (path: string) => context().find((entry) => entry.path === path)?.content;

describe("build context of the provided stack", () => {
  const written: string[] = [];
  afterEach(() => {
    for (const dir of written.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("holds the copy, the accounts of the stack, the archive service and the build files only", () => {
    const tops = [...new Set(context().map((entry) => entry.path.split("/")[0]))].sort();
    expect(tops).toEqual(["access-log-valve.xml", "application.Dockerfile", "archive", "archive.Dockerfile", "legacy-app", "rewrite.config", "tomcat-users.xml"]);
    expect(context().filter((entry) => entry.path.startsWith("legacy-app/")).map((entry) => entry.path).sort()).toEqual(copy.map((entry) => `legacy-app/${entry.path}`).sort());
    // Le service de la mesure, sans ses commentaires, qui citent TRAPS.md,
    // oracle/ et le banc (relecture Gemini de #330) : seul son code compte.
    const source = readFileSync(join(ROOT, "fixtures/archive-service/server.ts"), "utf8");
    expect(file("archive/server.ts")).toBe(source.split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n"));
  });

  it("gives the archive service without a comment that names the bench, its traps or its oracle (witness on the source)", () => {
    const source = readFileSync(join(ROOT, "fixtures/archive-service/server.ts"), "utf8");
    expect(source).toMatch(/TRAPS\.md/);
    const served = file("archive/server.ts") ?? "";
    expect(served).not.toMatch(/TRAPS\.md|oracle\/|\bbanc\b/i);
    expect(served.split("\n").filter((line) => line.trimStart().startsWith("//"))).toEqual([]);
    expect(served).toContain('const ROUTE = "/accuse-de-remise";');
  });

  it("gives Tomcat the accounts of the stack, and no other", () => {
    const users = file("tomcat-users.xml") ?? "";
    for (const user of stack.users) expect(users).toContain(`<user username="${user.username}" password="${user.password}" roles="${user.role}"/>`);
    expect(users.match(/<user /g)).toHaveLength(2);
  });

  it("holds no value of the measure", async () => {
    const env = await readBenchEnv();
    const measure = [env["FROZEN_DATE"], env["ARCHIVE_TOKEN"], ...parseUsers(readFileSync(join(ROOT, "fixtures/users.json"), "utf8")).map((user) => user.password)];
    for (const value of measure) {
      expect(value).toBeTruthy();
      expect(context().filter((entry) => entry.content.includes(value as string)).map((entry) => entry.path)).toEqual([]);
    }
    expect(context().map((entry) => entry.path).filter((path) => /(^|\/)(\.env|\.dev-archive-salt)$/.test(path))).toEqual([]);
  });

  it("names the bench nowhere outside the copy's own renaming", () => {
    expect(context().filter((entry) => /migrabench/i.test(entry.content)).map((entry) => entry.path)).toEqual([]);
  });

  it("gives every file the Dockerfiles copy", () => {
    for (const dockerfile of ["application.Dockerfile", "archive.Dockerfile"]) {
      const sources = [...(file(dockerfile) ?? "").matchAll(/^COPY (?!--from)(\S+) /gm)].map((match) => match[1] as string);
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) expect(context().some((entry) => entry.path === source || entry.path.startsWith(`${source}/`)), `${dockerfile}: ${source}`).toBe(true);
    }
  });

  it("is written to a temporary directory outside the repository", () => {
    const dir = writeContext(context());
    written.push(dir);
    expect(relative(ROOT, dir).startsWith("..")).toBe(true);
    expect(existsSync(join(dir, "legacy-app/pom.xml"))).toBe(true);
    expect(existsSync(join(dir, ".env"))).toBe(false);
  });
});
