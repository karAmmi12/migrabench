// Gardes du script qui verse un dépôt Maven dans le cache de construction du
// legacy (#149) ou de la pile fournie (#332), ou l'en extrait. Les appels à
// Docker se prouvent en CI ; un faux `docker` montre le cache visé.
import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const script = new URL("../scripts/maven-cache.sh", import.meta.url).pathname;
const legacyDockerfile = readFileSync(new URL("../fixtures/legacy-app/Dockerfile", import.meta.url), "utf8");

type Outcome = { code: number; stderr: string };

async function run(args: string[], dockerfile?: string): Promise<Outcome> {
  const env = { ...process.env };
  if (dockerfile !== undefined) {
    const dir = mkdtempSync(join(tmpdir(), "mb-maven-cache-"));
    env.MB_MAVEN_DOCKERFILE = join(dir, "Dockerfile");
    writeFileSync(env.MB_MAVEN_DOCKERFILE, dockerfile);
  }
  try {
    const { stderr } = await execFileAsync("bash", [script, ...args], { env });
    return { code: 0, stderr };
  } catch (error) {
    const failure = error as { code: number; stderr: string };
    return { code: failure.code, stderr: failure.stderr };
  }
}

// Un dossier absent : l'import s'arrête après les gardes, avant Docker.
const missing = join(tmpdir(), "mb-maven-cache-missing-directory");

describe("maven cache script", () => {
  it("refuses a call without a mode and a directory", async () => {
    expect(await run([])).toMatchObject({ code: 2, stderr: expect.stringContaining("usage:") });
  });

  it("refuses an unknown mode", async () => {
    expect(await run(["restore", missing])).toMatchObject({ code: 2, stderr: expect.stringContaining("usage:") });
  });

  it("passes its guards on the legacy Dockerfile", async () => {
    expect(await run(["import", missing])).toEqual({ code: 1, stderr: `No directory ${missing}\n` });
  });

  it("refuses a Dockerfile without a Maven build stage", async () => {
    const dockerfile = legacyDockerfile.replace(/^FROM maven:\S+ AS build$/m, "FROM eclipse-temurin:8 AS build");

    const { code, stderr } = await run(["import", missing], dockerfile);

    expect(code).toBe(1);
    expect(stderr).toContain("No 'FROM maven:… AS build' stage");
  });

  it("refuses a Dockerfile that does not mount the cache", async () => {
    const dockerfile = legacyDockerfile.replaceAll("id=migrabench-maven-repository,", "id=other,");

    const { code, stderr } = await run(["import", missing], dockerfile);

    expect(code).toBe(1);
    expect(stderr).toContain("does not mount the cache migrabench-maven-repository");
  });

  it("passes its guards on a copy of the legacy Dockerfile", async () => {
    expect(await run(["import", missing], legacyDockerfile)).toEqual({ code: 1, stderr: `No directory ${missing}\n` });
  });
});

describe("maven cache script, provided stack (#332)", () => {
  const providedDockerfile = readFileSync(new URL("../runner/provided-stack/files/application.Dockerfile", import.meta.url), "utf8");

  it("refuses an unknown stack", async () => {
    expect(await run(["import", missing, "other"])).toMatchObject({ code: 2, stderr: expect.stringContaining("usage:") });
  });

  it("passes its guards on the Dockerfile of the provided stack", async () => {
    expect(await run(["import", missing, "provided-stack"])).toEqual({ code: 1, stderr: `No directory ${missing}\n` });
  });

  it("refuses for the provided stack a Dockerfile that mounts the cache of the measure", async () => {
    const dockerfile = providedDockerfile.replaceAll("id=provided-stack-maven,", "id=migrabench-maven-repository,");

    const { code, stderr } = await run(["import", missing, "provided-stack"], dockerfile);

    expect(code).toBe(1);
    expect(stderr).toContain("does not mount the cache provided-stack-maven");
  });

  it.each([
    [[], "id=migrabench-maven-repository,", "id=provided-stack-maven,"],
    [["provided-stack"], "id=provided-stack-maven,", "id=migrabench-maven-repository,"],
  ])("mounts the cache of the requested stack, never the other (%j)", async (stack, own, other) => {
    const bin = mkdtempSync(join(tmpdir(), "mb-maven-cache-docker-"));
    const log = join(bin, "build.txt");
    // Le Dockerfile de la construction jetable arrive sur l'entrée standard.
    writeFileSync(join(bin, "docker"), `#!/bin/sh\ncat >> "${log}"\n`);
    chmodSync(join(bin, "docker"), 0o755);
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };

    for (const mode of ["import", "export"]) await execFileAsync("bash", [script, mode, mkdtempSync(join(tmpdir(), "mb-maven-cache-")), ...stack], { env });

    const dockerfiles = readFileSync(log, "utf8");
    expect(dockerfiles.split(own)).toHaveLength(3);
    expect(dockerfiles).not.toContain(other);
  });
});
