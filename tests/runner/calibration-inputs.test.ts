// Entrées de l'étalonnage (#113, revue de conception validée par Karim le
// 03/12, cas 1 à 3 et 9) : l'empreinte des fichiers suivis par Git qui font
// les relevés, sur la copie du dépôt et à un commit.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";
import { CALIBRATION_INPUTS, calibrationInputs, calibrationInputsAt, differingInputs, inputsDigest, isCalibrationInput } from "../../runner/calibration-inputs.ts";
import { ROOT } from "../../shared/root.ts";

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV }).trim();

const PATHS = ["gates/", ".nvmrc"];

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "mb-inputs-"));
  git(root, "init", "-q", "--initial-branch=main");
  write(root, "gates/role.ts", "role");
  write(root, "gates/tools/db.json", "{}");
  write(root, ".nvmrc", "22.23.5\n");
  write(root, "docs/x.md", "doc");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "first");
  return root;
}

describe("calibrationInputs", () => {
  it("lists the digest of every tracked file of its paths, and one digest of the list", async () => {
    const inputs = await calibrationInputs(repository(), PATHS);

    expect(Object.keys(inputs.files).sort()).toEqual([".nvmrc", "gates/role.ts", "gates/tools/db.json"]);
    expect(inputs.paths).toEqual(PATHS);
    expect(inputs.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(inputs.digest).toBe(inputsDigest(inputs.files));
  });

  it("does not change with a file outside its paths, nor with an untracked file", async () => {
    const root = repository();
    const before = await calibrationInputs(root, PATHS);
    write(root, "docs/x.md", "other");
    write(root, "gates/untracked.ts", "new");

    expect(await calibrationInputs(root, PATHS)).toEqual(before);
  });

  it.each([
    ["modified, even uncommitted", (root: string) => write(root, "gates/role.ts", "role // comment")],
    ["deleted", (root: string) => git(root, "rm", "-q", "gates/role.ts")],
    ["removed from the worktree only", (root: string) => execFileSync("rm", [join(root, "gates/role.ts")])],
    ["added", (root: string) => (write(root, "gates/new.ts", "n"), git(root, "add", "gates/new.ts"))],
  ])("names a file that is %s", async (_, change) => {
    const root = repository();
    const before = await calibrationInputs(root, PATHS);
    change(root);
    const after = await calibrationInputs(root, PATHS);

    expect(after.digest).not.toBe(before.digest);
    expect(differingInputs(before.files, after.files)).toHaveLength(1);
  });

  it("refuses a path that holds no tracked file: a list that examines nothing proves nothing", async () => {
    await expect(calibrationInputs(repository(), [...PATHS, "oracle/"])).rejects.toThrow("oracle/");
  });

  // Cas 9 : ce qu'un résultat déclare se recalcule à son commit du banc.
  it("gives at a commit what the worktree gave there, whatever changed since", async () => {
    const root = repository();
    const before = await calibrationInputs(root, PATHS);
    const commit = git(root, "rev-parse", "HEAD");
    write(root, "gates/role.ts", "changed");
    git(root, "commit", "-q", "-a", "-m", "second");

    expect(await calibrationInputsAt(root, commit, PATHS)).toEqual(before);
    expect((await calibrationInputsAt(root, "HEAD", PATHS)).digest).not.toBe(before.digest);
  });

  it("fails at a commit that the repository does not have", async () => {
    await expect(calibrationInputsAt(repository(), "0123456789012345678901234567890123456789", PATHS)).rejects.toThrow();
  });
});

// La liste déclarée (cas 1 et 2) couvre ce que l'étalonnage exécute.
describe("the declared calibration inputs", () => {
  it("hold tracked files for every path, on this copy of the bench", async () => {
    await expect(calibrationInputs()).resolves.toMatchObject({ paths: [...CALIBRATION_INPUTS] });
  });

  it("cover every file that runner/calibrate.ts imports, directly or not", () => {
    const imported = importClosure("runner/calibrate.ts");

    for (const witness of ["runner/measure.ts", "gates/registry.ts", "oracle/execute.ts", "shared/digest.ts", "scripts/users.ts"]) {
      expect(imported, `${witness} should be found`).toContain(witness);
    }
    expect(imported.filter((file) => !isCalibrationInput(file))).toEqual([]);
  });

  it("cover every file that the images of the stack copy from the repository", () => {
    const copied = ["fixtures/legacy-app/Dockerfile", "fixtures/archive-service/Dockerfile"].flatMap((dockerfile) =>
      [...readFileSync(join(ROOT, dockerfile), "utf8").matchAll(/^COPY (?!--from)(.+) \S+$/gm)].flatMap((match) => match[1]!.split(/\s+/)),
    );

    expect(copied).toContain("scripts/generate-tomcat-users.ts");
    expect(copied.filter((path) => !isCalibrationInput(path) && !isCalibrationInput(`${path}/`))).toEqual([]);
  });
});

// Fichiers .ts qu'importe `entry`, de proche en proche (imports relatifs).
function importClosure(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(join(ROOT, file), "utf8").matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)) {
      const target = normalize(join(dirname(file), match[1]!));
      if (existsSync(join(ROOT, target))) queue.push(target);
    }
  }
  return [...seen].sort();
}
