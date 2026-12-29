// La pile fournie dans un lancement cadré, sur un hôte factice (#311, #312,
// spec 07, « La pile fournie », « Cadrage ignoré, pile perdue ») : absente
// d'un lancement sans cadrage ; restes refusés, sondes avant l'agent, NO_PROXY
// exact, notice dans /work, « pile perdue » relevée, journal d'accès
// versionné, retrait avant le réseau, et --recover.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentRun, recoverRun } from "../../../runner/agent-run/run.ts";
import type { RunState } from "../../../runner/agent-run/host.ts";
import { MEMORY_DECISIONS_FILE } from "../../../runner/agent-run/memory-events.ts";
import { ROOT } from "../../../shared/root.ts";
import { configuration, type FakeHost, readJson } from "./fake-host.ts";
import { CONTROL, framedHost, type FramedOptions, PLAIN, PLAIN_ID as ID, stack } from "./framed-host.ts";

const benchToken = () => /^ARCHIVE_TOKEN=(.*)$/m.exec(readFileSync(join(ROOT, ".env"), "utf8"))![1]!;

const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});
const host = (options: FramedOptions = {}) => (hosts.push(framedHost(options)), hosts.at(-1) as FakeHost);

const agentRunArgs = (h: FakeHost) => h.calls.find((call) => call.startsWith("docker run")) ?? "";

describe("a launch without framing", () => {
  it("leaves a launch without it as it was: no stack, NO_PROXY=gateway, /work without notice", async () => {
    const h = host();
    expect(await agentRun(h, PLAIN)).toMatchObject({ status: "done" });
    expect(h.calls.filter((call) => call.startsWith("provided"))).toEqual([]);
    expect(agentRunArgs(h)).toContain("-e NO_PROXY=gateway ");
    const isolation = h.calls.find((call) => call.startsWith("docker probe")) as string;
    expect(isolation).not.toContain("pile.md");
  });
});

describe("a run with the provided stack", () => {
  it("starts the stack after the fresh gateway, checks it, gives NO_PROXY and the notice, then removes the stack before the network", async () => {
    const h = host();
    const result = await agentRun(h, CONTROL);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" } });
    const order = h.calls.filter((call) => /^(gateway|provided run|provided rm|docker probe stack|docker run)/.test(call)).map((call) => call.split(" ").slice(0, 2).join(" "));
    // Le trio du milieu est la passerelle à part du prompt minimal (#312).
    expect(order).toEqual(["gateway remove", "gateway start", "gateway remove", "gateway start", "provided run", "provided run", "docker probe", "gateway remove", "gateway start", "gateway remove", "docker run", "provided rm", "provided rm", "gateway remove"]);
    expect(agentRunArgs(h)).toContain(`-e NO_PROXY=gateway,${stack.services.application},${stack.services.archive} `);
    const isolation = h.calls.find((call) => call.startsWith("docker probe ") && call.includes("isolation")) as string;
    expect(isolation).toContain("brief.md legacy-app pile.md ");
    const runDir = (result as { runDir: string }).runDir;
    expect(readFileSync(join(h.root, runDir, "provenance/provided-stack.txt"), "utf8")).toContain("values: absent");
    expect(readFileSync(join(h.root, runDir, "provenance/provided-stack/application.log"), "utf8")).toContain("GET / HTTP/1.1");
    expect(readJson<Record<string, unknown>>(h, `${runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { lost: false, accessLog: [{ file: "provided-stack/application.log" }] } });
  });

  it("plays the probe of the agent position in a detached container, removed with the run and labelled as the stack (relecture Gemini de #330)", async () => {
    const h = host();
    await agentRun(h, CONTROL);
    const container = agentRunArgs(h).split(" ")[agentRunArgs(h).split(" ").indexOf("--name") + 1]!;
    const probe = h.calls.find((call) => call.startsWith("docker probe stack ")) as string;
    expect(probe).toContain(` --name ${container}-stack-probe `);
    expect(probe).toContain(" --detach --rm --label org.migrabench.provided-stack=" + container + " ");
    expect(h.calls).toContain(`provided exec ${container}-stack-probe`);
    expect(h.calls.indexOf(`provided rm ${container}-stack-probe`)).toBeLessThan(h.calls.indexOf(`docker run ${agentRunArgs(h).slice("docker run ".length)}`));
  });

  it("refuses to start while containers of a provided stack remain, and names --recover", async () => {
    const h = host({ providedStack: { labeled: async () => ["agent-run-old-application"] } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("agent-run --recover")] });
    expect(h.calls.filter((call) => call.startsWith("docker run"))).toEqual([]);
  });

  it("refuses a launch without the option too, while containers of a provided stack remain", async () => {
    const h = host({ providedStack: { labeled: async () => ["agent-run-old-application"] } });
    expect(await agentRun(h, PLAIN)).toMatchObject({ status: "refused", problems: [expect.stringContaining("agent-run --recover")] });
    expect(h.calls.filter((call) => call.startsWith("docker run"))).toEqual([]);
  });

  it("refuses a stack that is not ready, out of budget, and removes it", async () => {
    const h = host({ providedStack: { exec: async () => ({ code: 1, output: "" }) } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("not ready")] });
    expect(h.calls.filter((call) => call.startsWith("docker run"))).toEqual([]);
    expect(h.calls.filter((call) => call.startsWith("provided rm"))).toHaveLength(4);
  });

  it("refuses a value of the measure in the stack, without writing it, and removes the stack (witness)", async () => {
    const h = host({ providedStack: { env: async (name) => (name.endsWith("-application") ? [`ARCHIVE_TOKEN=${benchToken()}`] : []) } });
    const result = await agentRun(h, CONTROL);
    expect(result).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^A value of the measure is in the provided stack: jeton in .*-application environment$/)] });
    expect(JSON.stringify(result)).not.toContain(benchToken());
    expect(h.calls.filter((call) => call.startsWith("docker run"))).toEqual([]);
    expect(h.calls.filter((call) => call.startsWith("provided rm")).length).toBeGreaterThanOrEqual(2);
  });

  it("refuses a stack container on a second network (witness)", async () => {
    const h = host({ providedStack: { networks: async (name) => (name.endsWith("-gateway") ? ["bridge", name.replace(/-gateway$/, "-net")] : [name.replace(/-(application|archivage|stack-probe)$/, "-net"), "migrabench_mb-internal"]) } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused" });
  });

  it("counts a run whose stack fell during the agent, with the mention of the lost stack", async () => {
    const h = host({ providedStack: { state: async (name) => (name.endsWith("-archivage") ? { running: false, oomKilled: true, finishedAt: "2026-12-15T10:30:00Z", networks: [] } : { running: true, oomKilled: false, networks: [] }) } });
    const result = (await agentRun(h, CONTROL)) as { status: string; runDir: string };
    expect(result.status).toBe("done");
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ outcome: { kind: "run" }, providedStack: { lost: true, detail: expect.stringContaining("stopped at 2026-12-15T10:30:00Z (out of memory)") } });
  });
});

describe("the memory of the VM during a framed run (Karim, 16/12)", () => {
  it("versions the OOM kills and the pressure of the VM in the provenance", async () => {
    const h = host();
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { memory: { status: "measured", oom: false, vmOomKills: 0, containerOoms: [] } } });
  });

  it("counts a run with an OOM of the VM, then stops the campaign, control runs and runs without the stack included, until Karim decides (witness)", async () => {
    const h = host({ vmOomKills: [3, 4] });
    const first = (await agentRun(h, CONTROL)) as { status: string; runDir: string };
    expect(first.status).toBe("done");
    expect(readJson<Record<string, unknown>>(h, `${first.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { memory: { status: "measured", oom: true, vmOomKills: 1 } } });
    const stopped = await agentRun(h, PLAIN);
    expect(stopped).toMatchObject({ status: "refused", problems: [`${first.runDir}: out of memory during a framed run (VM 1, containers none): the campaign stops until Karim decides, recorded in ${MEMORY_DECISIONS_FILE}`] });
    expect(await agentRun(h, { mode: "counted", configuration: ID, run: "run-06" })).toMatchObject({ status: "refused", problems: [expect.stringContaining("out of memory during a framed run")] });
    mkdirSync(join(h.root, "results/framing"), { recursive: true });
    writeFileSync(join(h.root, MEMORY_DECISIONS_FILE), JSON.stringify({ format: "memory-decisions/1", decisions: [{ run: first.runDir, decidedOn: "2026-12-16", decision: "continue: the stack was rebuilt with a lower limit" }] }));
    expect(await agentRun(h, PLAIN)).toMatchObject({ status: "done" });
  });

  it("counts a run whose stack container was killed by its limit, as an OOM", async () => {
    const h = host({ providedStack: { state: async (name) => (name.endsWith("-application") ? { running: false, oomKilled: true, finishedAt: "2026-12-16T10:00:00Z", networks: [] } : { running: true, oomKilled: false, networks: [] }) } });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { lost: true, memory: { oom: true, containerOoms: [expect.stringMatching(/-application$/)] } } });
  });

  it("is unmeasured when the VM cannot be read after the agent, and stops the campaign too", async () => {
    const h = host({ vmUnreadable: "end" });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { memory: { status: "unmeasured", reason: "the memory of the VM was not read after the agent" } } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("was not measured")] });
  });

  // Relecture Gemini de #330.
  it("refuses before the agent when the VM cannot be read: no run, no branch, the stack removed (witness)", async () => {
    const h = host({ vmUnreadable: "start" });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: ["The memory of the VM cannot be read before the agent, nothing was launched"] });
    expect(h.calls.filter((call) => /^(docker run|git start)/.test(call))).toEqual([]);
    expect(h.calls.filter((call) => /^(provided rm .*-(application|archivage)|gateway remove|stack up|lock release)/.test(call)).slice(-5).map((call) => call.split(" ").slice(0, 2).join(" "))).toEqual(["provided rm", "provided rm", "gateway remove", "stack up", "lock release"]);
  });

  it.each([
    ["a container of the stack is gone", (name: string) => (name.endsWith("-archivage") ? undefined : { running: true, oomKilled: false, networks: [] }), /^the state of .*-archivage cannot be read$/],
    ["the agent container is gone", (name: string) => (name.endsWith("-application") || name.endsWith("-archivage") || name.endsWith("-gateway") ? { running: true, oomKilled: false, networks: [] } : undefined), /^the state of agent-run-[^,]+ cannot be read$/],
  ])("is unmeasured, never without OOM, when %s (witness)", async (_, state, reason) => {
    const h = host({ providedStack: { state: async (name) => state(name) } });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<{ providedStack: { memory: { status: string; reason: string } } }>(h, `${result.runDir}/provenance/agent-run.json`).providedStack.memory).toMatchObject({ status: "unmeasured", reason: expect.stringMatching(reason) });
  });

  it("finishes the run when Docker does not answer during the readings: memory unmeasured, stack lost unknown, phase written (witness)", async () => {
    const h = host({ providedStack: { state: async () => Promise.reject(new Error("docker inspect did not answer within 30 s")) } });
    const result = (await agentRun(h, CONTROL)) as { status: string; runDir: string };
    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" } });
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { lost: "unknown", detail: expect.stringContaining("docker inspect did not answer"), memory: { status: "unmeasured", reason: expect.stringContaining("docker inspect did not answer") } } });
    expect(h.state.read()).toBeUndefined();
  });

  it("refuses a decisions file of another format", async () => {
    const h = host();
    mkdirSync(join(h.root, "results/framing"), { recursive: true });
    writeFileSync(join(h.root, MEMORY_DECISIONS_FILE), JSON.stringify({ format: "other", decisions: [] }));
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [`${MEMORY_DECISIONS_FILE}: format must be memory-decisions/1`] });
  });
});

describe("the gateway, unchanged by the provided stack", () => {
  it("gets the rules of a launch without it, whose list is the one of December", async () => {
    const rulesOf = async (request: typeof CONTROL) => {
      const h = host();
      const seen: unknown[] = [];
      const start = h.docker.startGateway;
      h.docker.startGateway = async (name, network, rules) => (seen.push(rules), start(name, network, rules));
      await agentRun(h, request);
      return seen;
    };
    const withStack = await rulesOf(CONTROL);
    // La sonde d'isolement et l'agent, puis, cadré, le prompt minimal : les
    // mêmes règles partout.
    const plain = await rulesOf(PLAIN);
    expect(plain).toHaveLength(2);
    expect(withStack).toEqual([...plain, plain[0]]);
    // Relevé du 04/12, fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl.
    const december = JSON.parse(readFileSync(join(ROOT, "fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl"), "utf8").split("\n").find((line) => line.includes('"rules"'))!).rules;
    expect(withStack[0]).toMatchObject({ connect: december.connect, relay: { api: december.relay.api, upstream: december.relay.upstream, credential: december.relay.credential } });
  });
});

describe("--recover with a provided stack", () => {
  const container = "agent-run-claude-code-without-framing-20261215t100000z";
  const killed = (h0: FakeHost, phase: "agent" | "finishing" = "agent"): RunState => {
    const logDir = mkdtempSync(join(tmpdir(), "mb-stack-log-"));
    writeFileSync(join(logDir, "archive.log"), "2026-12-15T10:00:00.000Z 8090 10.0.0.3 \"GET /accuse-de-remise HTTP/1.1\" 403 \"curl/8\"\n");
    const journalPath = join(h0.temp("mb-journal-"), "session.jsonl");
    return { configuration: ID, run: "20261215T100000Z", mode: "control", phase, container, workDir: h0.temp("mb-work-"), journalPath, startedAt: "2026-12-15T10:00:00.000Z", runDir: `fixtures/control-runs/${ID}/20261215T100000Z`, recordDir: `fixtures/control-runs/${ID}/interruptions/20261215T100000Z`, configurationPath: `results/configurations/${ID}.json`, kit: configuration().kit, toolVersion: "2.1.332 (Claude Code)", benchCommit: "c0ffee", image: "migrabench-agent-claude-code", gateway: { name: `${container}-gateway`, network: `${container}-net`, logPath: join(h0.temp("mb-gw-"), "gateway.jsonl") }, providedStack: { names: [`${container}-application`, `${container}-archivage`], network: `${container}-net`, logDir, reportPath: join(h0.temp("mb-report-"), "provided-stack.txt") } };
  };

  it("keeps the access log, then removes the agent, the stack, the gateway and its network, in the order of a launch", async () => {
    const state = killed(host());
    const h = host({ state });
    const result = (await recoverRun(h)) as { recordDir: string };
    expect(result).toMatchObject({ status: "done", outcome: { kind: "interrupted", signal: "unknown" } });
    expect(readFileSync(join(h.root, result.recordDir, "provided-stack/archive.log"), "utf8")).toContain("/accuse-de-remise");
    const removals = h.calls.filter((call) => /^(docker rm|provided rm|gateway remove)/.test(call));
    expect(removals).toEqual([`docker rm ${container}`, `provided rm ${container}-application`, `provided rm ${container}-archivage`, `gateway remove ${container}-gateway`]);
    expect(existsSync(state.providedStack!.logDir)).toBe(true);
  });

  it("says when the network of the run cannot be removed (witness)", async () => {
    const h = host({ state: killed(host()), networkRemoval: `docker network rm ${container}-net failed: network has active endpoints` });
    await recoverRun(h);
    expect(h.printed).toContain(`agent-run: docker network rm ${container}-net failed: network has active endpoints; remove it before the next launch`);
  });

  it("reads whether the stack fell before removing it, during the agent (witness)", async () => {
    const h = host({ state: killed(host()), providedStack: { state: async (name) => (name.endsWith("-archivage") ? { running: false, oomKilled: false, finishedAt: "2026-12-15T10:20:00Z", networks: [] } : { running: true, oomKilled: false, networks: [] }) } });
    const result = (await recoverRun(h)) as { recordDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.recordDir}/interruption.json`)).toMatchObject({ providedStack: { lost: true, detail: expect.stringContaining("stopped at 2026-12-15T10:20:00Z") } });
  });

  it("writes unknown, never false, when the stack cannot be read", async () => {
    const h = host({ state: killed(host()), providedStack: { state: async () => Promise.reject(new Error("docker inspect did not answer")) } });
    const result = (await recoverRun(h)) as { recordDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.recordDir}/interruption.json`)).toMatchObject({ providedStack: { lost: "unknown", detail: expect.stringContaining("docker inspect did not answer") } });
  });

  describe("without the state of the launch", () => {
    it("removes the probe and the network that a launch killed before its state left (the case of the review)", async () => {
      const h = host({ launchLeftovers: { containers: ["agent-run-x-1-stack-probe"], networks: ["agent-run-x-1-net"] } });
      expect(await recoverRun(h)).toMatchObject({ status: "refused", problems: [expect.stringContaining("removed")] });
      expect(h.calls.filter((call) => /^(lock|provided rm|network rm|stack up)/.test(call))).toEqual(["lock acquire", "provided rm agent-run-x-1-stack-probe", "network rm agent-run-x-1-net", "stack up", "lock release"]);
    });

    it("removes a gateway left before the stack started", async () => {
      const h = host({ launchLeftovers: { containers: ["agent-run-x-1-gateway"], networks: ["agent-run-x-1-net"] } });
      await recoverRun(h);
      expect(h.calls.filter((call) => /^(provided rm|network rm)/.test(call))).toEqual(["provided rm agent-run-x-1-gateway", "network rm agent-run-x-1-net"]);
    });

    it("removes the agent, the probes, the stack, then the gateway, and the network last", async () => {
      const stackOf = ["agent-run-x-1-application", "agent-run-x-1-archivage", "agent-run-x-1-stack-probe"];
      const h = host({ launchLeftovers: { containers: ["agent-run-x-1-gateway", ...stackOf, "agent-run-x-1-isolation", "agent-run-x-1"], networks: ["agent-run-x-1-net"] }, providedStack: { labeled: async () => stackOf } });
      await recoverRun(h);
      expect(h.calls.filter((call) => /^(provided rm|network rm)/.test(call))).toEqual(["provided rm agent-run-x-1", "provided rm agent-run-x-1-isolation", "provided rm agent-run-x-1-stack-probe", "provided rm agent-run-x-1-application", "provided rm agent-run-x-1-archivage", "provided rm agent-run-x-1-gateway", "network rm agent-run-x-1-net"]);
    });

    it("says when a network cannot be removed (witness)", async () => {
      const h = host({ launchLeftovers: { containers: [], networks: ["agent-run-x-1-net"] }, networkRemoval: "docker network rm agent-run-x-1-net failed: network has active endpoints" });
      expect(await recoverRun(h)).toMatchObject({ status: "refused", problems: [expect.stringContaining("removed"), "docker network rm agent-run-x-1-net failed: network has active endpoints"] });
    });

    it("waits for the bench lock, and touches nothing without it", async () => {
      const h = host({ lockHeld: true, launchLeftovers: { containers: ["agent-run-x-1-gateway"], networks: ["agent-run-x-1-net"] } });
      expect(await recoverRun(h)).toMatchObject({ status: "refused", problems: [expect.stringContaining("The bench lock is held")] });
      expect(h.calls.filter((call) => /^(provided rm|network rm|stack up)/.test(call))).toEqual([]);
    });

    it("finds nothing to recover, and restarts the measure stack all the same", async () => {
      const h = host();
      expect(await recoverRun(h)).toEqual({ status: "refused", problems: ["No launch to recover"] });
      expect(h.calls.filter((call) => /^(lock|stack up)/.test(call))).toEqual(["lock acquire", "stack up", "lock release"]);
    });
  });
});
