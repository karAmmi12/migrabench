// Le `docker run` de l'agent sur l'hôte réel (runner/agent-run/real-host.ts ;
// revue de #234) : arrêt au plafond, démon muet au-delà de l'échéance,
// conteneur tué par sa limite de mémoire, signal reçu avant l'écoute. Un faux
// `docker`, en tête du PATH, joue le client et le démon.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AGENT_STOP, runAgent, startGateway } from "../../../runner/agent-run/real-host.ts";
import { DOCKER_TIMEOUTS } from "../../../shared/docker-timeouts.ts";

const dir = mkdtempSync(join(tmpdir(), "mb-agent-docker-"));
const log = join(dir, "calls.log");
// `run` écrit une ligne de journal puis attend ; `stop` et `rm` le tuent ;
// MODE=mute : le démon ne répond plus ; MODE=oom : le conteneur sort en 137.
writeFileSync(
  join(dir, "docker"),
  `#!/bin/sh
echo "$*" >> "${log}"
case "$1" in
  run) case "$*" in *--detach*) exit 0 ;; esac; echo $$ > "${dir}/run.pid"; echo '{"type":"system","subtype":"init"}'; [ "$MODE" = oom ] && exit 137; exec sleep 5 ;;
  stop|rm) [ "$MODE" = mute ] && exec sleep 5; kill "$(cat "${dir}/run.pid")" 2>/dev/null; exit 0 ;;
  inspect) if [ "$MODE" = oom ]; then echo "137 true"; else echo "143 false"; fi ;;
  version) [ "$MODE" = mute ] && exec sleep 5; echo 27 ;;
  logs) echo '{"kind":"started"}' ;;
esac
`,
);
chmodSync(join(dir, "docker"), 0o755);

const saved = { path: process.env.PATH, command: DOCKER_TIMEOUTS.command, daemonCheck: DOCKER_TIMEOUTS.daemonCheck, grace: AGENT_STOP.graceSeconds };
beforeAll(() => {
  process.env.PATH = `${dir}${delimiter}${process.env.PATH ?? ""}`;
  // Assez long pour une suite chargée, plus court que le démon muet (5 s).
  DOCKER_TIMEOUTS.command = 2000;
  DOCKER_TIMEOUTS.daemonCheck = 2000;
  AGENT_STOP.graceSeconds = 0;
});
afterEach(() => {
  delete process.env.MODE;
  writeFileSync(log, "");
});
afterAll(() => {
  process.env.PATH = saved.path;
  DOCKER_TIMEOUTS.command = saved.command;
  DOCKER_TIMEOUTS.daemonCheck = saved.daemonCheck;
  AGENT_STOP.graceSeconds = saved.grace;
  rmSync(dir, { recursive: true, force: true });
});

function launch(ceilingMs: number, abort = new AbortController().signal) {
  return runAgent({ args: ["run", "--name", "agent-run-x", "image"], container: "agent-run-x", workDir: dir, journalPath: join(dir, "session.jsonl"), stderrPath: join(dir, "stderr.txt"), ceilingMs, abort });
}

describe("the docker run of the agent", { timeout: 20_000 }, () => {
  it("stops the container at the ceiling, writes the journal as it comes, and reads the exit of the container", async () => {
    const exit = await launch(100);
    expect(exit).toEqual({ exitCode: 143, stoppedAtCeiling: true, oomKilled: false });
    expect(readFileSync(join(dir, "session.jsonl"), "utf8")).toBe('{"type":"system","subtype":"init"}\n');
    expect(readFileSync(log, "utf8")).toContain("stop --time 0 agent-run-x");
  });

  it("is a bench failure when the daemon does not stop the container by the deadline", async () => {
    process.env.MODE = "mute";
    const exit = await launch(100);
    expect(exit.stoppedAtCeiling).toBe(true);
    expect(exit.dockerFailure).toMatch(/did not (answer|stop)/);
  });

  it("reads a container killed by its memory limit: the run counts (C1)", async () => {
    process.env.MODE = "oom";
    expect(await launch(60_000)).toEqual({ exitCode: 137, stoppedAtCeiling: false, oomKilled: true });
  });

  it("removes the container at once for a signal received before the launch listened", async () => {
    const controller = new AbortController();
    controller.abort();
    const exit = await launch(60_000, controller.signal);
    expect(exit.stoppedAtCeiling).toBe(false);
    expect(readFileSync(log, "utf8")).toContain("rm --force agent-run-x");
  });
});

describe("the docker run of the gateway", () => {
  it("gets the secret of a relay by the name of its variable, never its value (#256, A5)", async () => {
    await startGateway("agent-run-x-gateway", "agent-run-x-net", { connect: [], relay: { api: "anthropic", upstream: "https://api.anthropic.com", name: "m", annex: [], effort: "high", credential: { variable: "CLAUDE_CODE_OAUTH_TOKEN", header: "authorization" } } });

    const run = readFileSync(log, "utf8").split("\n").find((line) => line.startsWith("run "));
    expect(run).toContain("--env CLAUDE_CODE_OAUTH_TOKEN --env GATEWAY_RULES=");
  });
});
