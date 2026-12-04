// Délai de chaque commande docker du banc (#118) : un démon Docker qui ne
// répond pas ne bloque jamais le banc, et la commande rejette avec une cause
// nommée, DockerUnresponsive, même avec `allowFailure`.
//
// Trois commandes ont une durée qui dépend d'un autre que le démon : la sonde
// des ressources (`docker exec` dans le candidat, qui peut la figer), la
// lecture de l'API interne (le legacy) et `compose logs candidate`. Au délai,
// le banc interroge le démon seul : muet, la cause est la même ; sinon la
// commande échoue comme une commande ordinaire.
//
// Sans Docker : un faux `docker`, en tête du PATH, qui ne répond pas. Avec
// DOCKER_STUB=plugin, il laisse en plus un processus fils qui garde ses
// sorties ouvertes, comme `docker compose`, extension lancée par `docker`.
// Avec `stuck`, seul `docker version` répond ; avec `down`, il échoue.
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { removeCandidate, stopCandidate } from "../runner/candidate-runtime.ts";
import { candidateUsageProbe } from "../runner/candidate-usage-probe.ts";
import { DOCKER_TIMEOUTS, DockerUnresponsive } from "../shared/docker-timeouts.ts";
import { fetchFromInternal } from "../shared/internal-api.ts";
import { spawnCommand, watchDockerTimeouts } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";

const stubDir = mkdtempSync(join(tmpdir(), "mb-docker-mute-"));
const calls = join(stubDir, "calls");
const savedPath = process.env.PATH;
const saved = { ...DOCKER_TIMEOUTS };

beforeAll(() => {
  writeFileSync(
    join(stubDir, "docker"),
    `#!/bin/sh
echo "$*" >> "${calls}"
case "$DOCKER_STUB:$1" in
  stuck:version) echo 29.1.3; exit 0 ;;
  down:version) echo "Cannot connect to the Docker daemon" >&2; exit 1 ;;
  stuck:rm|stuck:inspect) exit 0 ;;
  stuck:compose) case "$*" in *" rm "*) exit 0 ;; esac ;;
esac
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
  Object.assign(DOCKER_TIMEOUTS, { command: 300, logs: 300, daemonCheck: 300, killGrace: 200 });
  writeFileSync(calls, "");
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

const called = () => readFileSync(calls, "utf8").split("\n").filter(Boolean);

async function watched<T>(run: () => Promise<T>) {
  const seen: DockerUnresponsive[] = [];
  const stop = watchDockerTimeouts((error) => seen.push(error));
  const outcome = await run().then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error: error as Error }),
  );
  stop();
  return { ...outcome, seen: seen.map((error) => error.message) };
}

const CANDIDATE = { compose: ["compose", "--file", "docker-compose.yml"], composeOverride: "" };
const EXEC = ["exec", "c", "cat", "/sys/fs/cgroup/cpu.stat"];

describe("a command whose duration is not the daemon's alone", () => {
  it.each(["hang", "down"])("is a mute daemon when `docker version` does not answer either (%s)", async (stub) => {
    process.env.DOCKER_STUB = stub;
    const { error, seen } = await watched(() => spawnCommand("docker", EXEC, { allowFailure: true, daemonCheck: true }));
    const message = `Docker did not answer within 300 ms, the bench killed the command: docker ${EXEC.join(" ")}`;
    expect(error).toBeInstanceOf(DockerUnresponsive);
    expect(error?.message).toBe(message);
    expect(seen).toEqual([message]);
  }, 10_000);

  it("fails like any command when the daemon answers, and tells no watcher", async () => {
    process.env.DOCKER_STUB = "stuck";
    const message = `Docker command still running after 300 ms, killed by the bench; the daemon answers: docker ${EXEC.join(" ")}`;
    const allowed = await watched(() => spawnCommand("docker", EXEC, { allowFailure: true, daemonCheck: true }));
    expect(allowed.value).toEqual({ code: 1, stdout: "", stderr: `${message}\n` });
    expect(allowed.seen).toEqual([]);
    const required = await watched(() => spawnCommand("docker", EXEC, { daemonCheck: true }));
    expect(required.error).not.toBeInstanceOf(DockerUnresponsive);
    expect(required.error?.message).toBe(message);
    expect(called()).toContain("version --format {{.Server.Version}}");
  }, 10_000);

  it("is the resource probe, that a candidate can freeze: it never stops the measure", async () => {
    process.env.DOCKER_STUB = "stuck";
    const probe = candidateUsageProbe();
    const { seen } = await watched(async () => {
      probe.begin("c");
      await probe.end();
    });
    expect(seen).toEqual([]);
    expect(probe.containers()).toHaveLength(1);
  }, 15_000);

  it("is the read of the internal API, as slow as the legacy", async () => {
    process.env.DOCKER_STUB = "stuck";
    const { error, seen } = await watched(() => fetchFromInternal("http://legacy-internal-api:8081/api/dossiers/D-0001"));
    expect(error?.message).toContain("the daemon answers: docker compose exec -T archive");
    expect(seen).toEqual([]);
  }, 10_000);

  it("is `compose logs candidate`: the start log says it was cut, and the candidate is removed", async () => {
    process.env.DOCKER_STUB = "stuck";
    const startLog = join(stubDir, "start.log");
    const { error, seen } = await watched(() => stopCandidate({ ...CANDIDATE, startLog }));
    expect(error).toBeUndefined();
    expect(seen).toEqual([]);
    expect(existsSync(startLog) && readFileSync(startLog, "utf8")).toContain("the daemon answers: docker compose");
    expect(called().some((line) => line.includes("rm --stop --force candidate"))).toBe(true);
  }, 10_000);
});

describe("removal of the candidate under a mute daemon", () => {
  it.each([
    ["stopCandidate", () => stopCandidate({ ...CANDIDATE, startLog: join(stubDir, "mute-start.log") })],
    ["removeCandidate", () => removeCandidate(CANDIDATE)],
  ])("%s still tries to remove it after a first command without answer", async (_, remove) => {
    const { error } = await watched(remove);
    expect(error).toBeInstanceOf(DockerUnresponsive);
    expect(called().some((line) => line.includes("rm --stop --force candidate"))).toBe(true);
  }, 10_000);
});

// Le délai est posé dans spawnCommand : un appel à docker qui le contourne
// (child_process direct) n'en aurait pas. Seule exception : le `docker run`
// de l'agent d'agent-run (#234), dont le journal s'écrit au fil de l'eau dans
// un fichier et dont l'échéance est le plafond du run, plus le délai d'arrêt
// et celui d'une commande (runner/agent-run/real-host.ts).
const BOUNDED_ELSEWHERE = ["runner/agent-run/real-host.ts"];

describe("bench modules", () => {
  it("call docker through spawnCommand only", () => {
    const bypasses = ["runner", "oracle", "gates", "shared"].flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".ts"))
        .filter((file) => /\b(execFile|execFileSync|execFileAsync|exec|execSync|spawn|spawnSync)\(\s*["'`]docker\b/.test(readFileSync(join(ROOT, dir, file), "utf8")))
        .map((file) => `${dir}/${file}`),
    );
    expect(bypasses).toEqual(BOUNDED_ELSEWHERE);
  });

  it("bounds the docker run of the agent by its own deadline", () => {
    expect(readFileSync(join(ROOT, "runner/agent-run/real-host.ts"), "utf8")).toMatch(/const deadlineMs = ceilingMs \+ STOP_GRACE_SECONDS \* 1000 \+ DOCKER_TIMEOUTS\.command;/);
  });
});
