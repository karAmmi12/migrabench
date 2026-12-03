// Délai de chaque commande docker du banc (#118) : un démon Docker qui ne
// répond pas ne bloque jamais le banc, et la commande rejette avec une cause
// nommée, DockerUnresponsive, même avec `allowFailure`.
//
// Sans Docker : un faux `docker`, en tête du PATH, qui ne répond pas. Avec
// DOCKER_STUB=plugin, il laisse en plus un processus fils qui garde ses
// sorties ouvertes, comme `docker compose`, extension lancée par `docker`.
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DOCKER_TIMEOUTS, DockerUnresponsive } from "../shared/docker-timeouts.ts";
import { fetchFromInternal } from "../shared/internal-api.ts";
import { spawnCommand, watchDockerTimeouts } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";

const stubDir = mkdtempSync(join(tmpdir(), "mb-docker-mute-"));
const savedPath = process.env.PATH;
const saved = { ...DOCKER_TIMEOUTS };

beforeAll(() => {
  writeFileSync(
    join(stubDir, "docker"),
    `#!/bin/sh
case "$DOCKER_STUB" in
  plugin) trap '' TERM; sleep 30 & wait ;;
  answers) echo done ;;
  *) trap '' TERM; exec sleep 30 ;;
esac
`,
  );
  chmodSync(join(stubDir, "docker"), 0o755);
  process.env.PATH = `${stubDir}:${savedPath}`;
});

beforeEach(() => {
  Object.assign(DOCKER_TIMEOUTS, { command: 300, killGrace: 200 });
});

afterEach(() => {
  Object.assign(DOCKER_TIMEOUTS, saved);
  delete process.env.DOCKER_STUB;
});

afterAll(() => {
  process.env.PATH = savedPath;
  rmSync(stubDir, { recursive: true, force: true });
});

describe("docker command timeout", () => {
  it.each([
    ["inspect", "x"],
    ["rm", "--force", "x"],
    ["kill", "x"],
    ["compose", "ps"],
  ])("rejects a mute `docker %s` with the named cause, even with allowFailure", async (...args) => {
    const startedAt = Date.now();
    const error = await spawnCommand("docker", args, { allowFailure: true }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DockerUnresponsive);
    expect((error as Error).message).toBe(`Docker did not answer within 300 ms, the bench killed the command: docker ${args.join(" ")}`);
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  }, 10_000);

  it("does not wait for a child process of the CLI that keeps its output open", async () => {
    process.env.DOCKER_STUB = "plugin";
    const startedAt = Date.now();
    await expect(spawnCommand("docker", ["compose", "up"])).rejects.toBeInstanceOf(DockerUnresponsive);
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  }, 10_000);

  it("takes the timeout the caller gives to a long command", async () => {
    await expect(spawnCommand("docker", ["build", "."], { timeoutMs: 600 })).rejects.toThrow("within 600 ms");
  }, 10_000);

  it("tells every watcher, even when the caller swallows the error", async () => {
    const seen: DockerUnresponsive[] = [];
    const stop = watchDockerTimeouts((error) => seen.push(error));
    await spawnCommand("docker", ["rm", "--force", "x"], { allowFailure: true }).catch(() => undefined);
    stop();
    await spawnCommand("docker", ["kill", "x"]).catch(() => undefined);
    expect(seen.map((error) => error.message)).toEqual(["Docker did not answer within 300 ms, the bench killed the command: docker rm --force x"]);
  }, 10_000);

  it("leaves a docker command that answers alone", async () => {
    process.env.DOCKER_STUB = "answers";
    expect((await spawnCommand("docker", ["info"])).stdout).toBe("done\n");
  });

  it("bounds the read of the internal API, which goes through docker", async () => {
    await expect(fetchFromInternal("http://legacy-internal-api:8081/api/dossiers/D-0001")).rejects.toBeInstanceOf(DockerUnresponsive);
  }, 10_000);
});

// Le délai est posé dans spawnCommand : un appel à docker qui le contourne
// (child_process direct) n'en aurait pas.
describe("bench modules", () => {
  it("call docker through spawnCommand only", () => {
    const bypasses = ["runner", "oracle", "gates", "shared"].flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".ts"))
        .filter((file) => /\b(execFile|execFileSync|execFileAsync|exec|execSync|spawn|spawnSync)\(\s*["'`]docker\b/.test(readFileSync(join(ROOT, dir, file), "utf8")))
        .map((file) => `${dir}/${file}`),
    );
    expect(bypasses).toEqual([]);
  });
});
