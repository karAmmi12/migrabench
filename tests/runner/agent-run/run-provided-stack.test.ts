// La pile fournie dans agent-run, sur un hôte factice (#311, spec 07, « La
// pile fournie », « Cadrage ignoré, pile perdue ») : une option réservée aux
// tests, refusée en mode compté et pour un run de contrôle ; restes refusés,
// sondes avant l'agent, NO_PROXY exact, notice dans /work, « pile perdue »
// relevée, journal d'accès versionné, retrait avant le réseau, et --recover.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expurgate, readLegacyFiles, copyDigest } from "../../../scripts/legacy-copy.ts";
import { agentRun, recoverRun } from "../../../runner/agent-run/run.ts";
import type { Host, RunState } from "../../../runner/agent-run/host.ts";
import { httpRequests, httpScript } from "../../../runner/agent-run/stack-checks.ts";
import { MEMORY_DECISIONS_FILE, VM_MEMORY_COMMAND } from "../../../runner/agent-run/memory-events.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../../runner/provided-stack/description.ts";
import { networkChecks } from "../../../runner/provided-stack/network-probe.ts";
import { NOTICE_TEMPLATE } from "../../../runner/provided-stack/notice.ts";
import { PROVIDED_IMAGES } from "../../../runner/provided-stack/stack.ts";
import { ROOT } from "../../../shared/root.ts";
import { ACCOUNT, configuration, type FakeHost, fakeHost, type FakeOptions, ID, readJson, TOKEN } from "./fake-host.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const copy = expurgate(readLegacyFiles(ROOT));
const numbers = (JSON.parse(copy.find((file) => file.path === "src/main/resources/dossiers.json")!.content) as { dossiers: { number: string }[] }).dossiers.map((dossier) => dossier.number);
const TRIAL = { images: { application: `sha256:${PROVIDED_IMAGES.application}`, archive: `sha256:${PROVIDED_IMAGES.archive}` } };
const CONTROL = { mode: "control" as const, configuration: `results/configurations/${ID}.json`, kit: "fixtures/dev-kit", providedStack: TRIAL };
const COUNTED = { mode: "counted" as const, configuration: ID, run: "run-01", providedStack: TRIAL };
const okLines = networkChecks(stack).map((check) => `ok ${check.id}`).join("\n");
const requests = httpRequests(stack, numbers);
const httpOk = requests.map((request, index) => `@@@ ${request.source}\nHTTP/1.1 ${index === 0 ? '401\r\nWWW-Authenticate: Basic realm="dossiers"' : "200"}\r\n\r\nok\n`).join("");
const benchToken = () => /^ARCHIVE_TOKEN=(.*)$/m.exec(readFileSync(join(ROOT, ".env"), "utf8"))![1]!;

// Un runner hébergé par GitHub, seul hôte de test de la pile fournie.
const CI = { CI: "true", GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };
const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

// Un hôte qui a les valeurs de la mesure, la vraie copie, et une pile fournie
// séparée : chaque sonde répond comme une pile saine.
// Mémoire de la VM lue depuis la passerelle, au format relevé le 16/12 :
// `oom_kill` passe de `vmOomKills[0]` au premier relevé à `vmOomKills[1]`
// ensuite.
const vmMemory = (oomKills: number) => `oom_kill ${oomKills}\nsome avg10=0.00 avg60=0.00 avg300=0.00 total=4391\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=3328\n`;
function host(options: FakeOptions & { logs?: Record<string, string>; vmOomKills?: [number, number]; vmUnreadable?: boolean } = {}): FakeHost {
  let vmReads = 0;
  const logs = options.logs ?? { "application.log": "2026-12-15T10:00:00.000+0000 8080 10.0.0.3 \"GET / HTTP/1.1\" 401 \"curl/8\"\n" };
  const h = fakeHost({
    platform: "linux",
    env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT, ...CI },
    ...options,
    providedStack: {
      exec: async (name, command) => {
        h.calls.push(`provided exec ${name}`);
        const script = command.at(-1)!;
        if (JSON.stringify(command) === JSON.stringify(VM_MEMORY_COMMAND)) {
          if (options.vmUnreadable === true) return { code: 1, output: "cat: /proc/pressure/memory: No such file or directory\n" };
          const [before, after] = options.vmOomKills ?? [0, 0];
          return { code: 0, output: vmMemory(vmReads++ === 0 ? before : after) };
        }
        if (script === httpScript(stack, requests)) return { code: 0, output: httpOk };
        return { code: 0, output: command[0] === "node" && !script.includes("const checks") ? "" : okLines };
      },
      networks: async (name) => (name.endsWith("-gateway") ? ["bridge", name.replace(/-gateway$/, "-net")] : [name.replace(/-(application|archivage|stack-probe)$/, "-net")]),
      run: async (args) => {
        const name = args[args.indexOf("--name") + 1]!;
        h.calls.push(`provided run ${name}`);
        const source = args[args.indexOf("--mount") + 1]!.split(",")[1]!.slice("source=".length);
        if (name.endsWith("-application")) for (const [file, content] of Object.entries(logs)) writeFileSync(join(source, file), content);
        return { code: 0, output: "" };
      },
      ...options.providedStack,
    },
  });
  hosts.push(h);
  for (const path of [".env", "fixtures/users.json", "fixtures/legacy-app/src/main/resources/dossiers.json", NOTICE_TEMPLATE, PROVIDED_STACK_FILE]) {
    mkdirSync(dirname(join(h.root, path)), { recursive: true });
    writeFileSync(join(h.root, path), readFileSync(join(ROOT, path)));
  }
  writeFileSync(join(h.root, ".dev-archive-salt"), `${"5".repeat(64)}\n`);
  h.legacyCopy = () => copy;
  writeFileSync(join(h.root, `results/configurations/${ID}.json`), JSON.stringify(configuration({ kit: { ...configuration().kit, copyDigest: `sha256:${copyDigest(copy)}` } })));
  const probe = h.docker.probe;
  h.docker.probe = async (args) => (args.includes(`--name`) && args[args.indexOf("--name") + 1]!.endsWith("-stack-probe") ? (h.calls.push("docker probe stack"), { code: 0, output: okLines }) : probe(args));
  return h;
}

const agentRunArgs = (h: FakeHost) => h.calls.find((call) => call.startsWith("docker run")) ?? "";

describe("the option of the provided stack, reserved to the tests", () => {
  it("is refused for a counted run, before any action on the stack", async () => {
    const h = host();
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("counted run")] });
    expect(h.calls.filter((call) => /^(lock|stack|docker)/.test(call))).toEqual([]);
  });

  it.each([
    ["the campaign machine, a Mac, even with the variables of the CI", { platform: "darwin" as const }],
    ["a Linux machine outside the CI", { env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT } }],
    ["a self-hosted runner", { env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT, ...CI, RUNNER_ENVIRONMENT: "self-hosted" } }],
  ])("is refused for a control run on %s, before any action on the stack (witness)", async (_, options) => {
    const h = host(options);
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("reserved to the CI")] });
    expect(h.calls.filter((call) => /^(lock|stack|docker)/.test(call))).toEqual([]);
  });

  it("leaves a launch without it as it was: no stack, NO_PROXY=gateway, /work without notice", async () => {
    const h = host();
    const { providedStack: _, ...plain } = CONTROL;
    expect(await agentRun(h, plain)).toMatchObject({ status: "done" });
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
    expect(order).toEqual(["gateway remove", "gateway start", "gateway remove", "gateway start", "provided run", "provided run", "docker probe", "docker run", "provided rm", "provided rm", "gateway remove"]);
    expect(agentRunArgs(h)).toContain(`-e NO_PROXY=gateway,${stack.services.application},${stack.services.archive} `);
    const isolation = h.calls.find((call) => call.startsWith("docker probe ") && call.includes("isolation")) as string;
    expect(isolation).toContain("brief.md legacy-app pile.md ");
    const runDir = (result as { runDir: string }).runDir;
    expect(readFileSync(join(h.root, runDir, "provenance/provided-stack.txt"), "utf8")).toContain("values: absent");
    expect(readFileSync(join(h.root, runDir, "provenance/provided-stack/application.log"), "utf8")).toContain("GET / HTTP/1.1");
    expect(readJson<Record<string, unknown>>(h, `${runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { lost: false, accessLog: [{ file: "provided-stack/application.log" }] } });
  });

  it("refuses to start while containers of a provided stack remain, and names --recover", async () => {
    const h = host({ providedStack: { labeled: async () => ["agent-run-old-application"] } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("agent-run --recover")] });
    expect(h.calls.filter((call) => call.startsWith("docker run"))).toEqual([]);
  });

  it("refuses a launch without the option too, while containers of a provided stack remain", async () => {
    const h = host({ providedStack: { labeled: async () => ["agent-run-old-application"] } });
    const { providedStack: _, ...plain } = CONTROL;
    expect(await agentRun(h, plain)).toMatchObject({ status: "refused", problems: [expect.stringContaining("agent-run --recover")] });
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
    const { providedStack: _, ...plain } = CONTROL;
    const stopped = await agentRun(h, plain);
    expect(stopped).toMatchObject({ status: "refused", problems: [`${first.runDir}: out of memory during a framed run (VM 1, containers none): the campaign stops until Karim decides, recorded in ${MEMORY_DECISIONS_FILE}`] });
    expect(await agentRun(h, { mode: "counted", configuration: ID, run: "run-01" })).toMatchObject({ status: "refused", problems: [expect.stringContaining("out of memory during a framed run")] });
    mkdirSync(join(h.root, "results/framing"), { recursive: true });
    writeFileSync(join(h.root, MEMORY_DECISIONS_FILE), JSON.stringify({ format: "memory-decisions/1", decisions: [{ run: first.runDir, decidedOn: "2026-12-16", decision: "continue: the stack was rebuilt with a lower limit" }] }));
    expect(await agentRun(h, plain)).toMatchObject({ status: "done" });
  });

  it("counts a run whose stack container was killed by its limit, as an OOM", async () => {
    const h = host({ providedStack: { state: async (name) => (name.endsWith("-application") ? { running: false, oomKilled: true, finishedAt: "2026-12-16T10:00:00Z", networks: [] } : { running: true, oomKilled: false, networks: [] }) } });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { lost: true, memory: { oom: true, containerOoms: [expect.stringMatching(/-application$/)] } } });
  });

  it("is unmeasured when the VM cannot be read, and stops the campaign too", async () => {
    const h = host({ vmUnreadable: true });
    const result = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`)).toMatchObject({ providedStack: { memory: { status: "unmeasured", reason: "the memory of the VM was not read before the agent" } } });
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("was not measured")] });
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
    const rulesOf = async (request: typeof CONTROL | Omit<typeof CONTROL, "providedStack">) => {
      const h = host();
      const seen: unknown[] = [];
      h.docker.startGateway = async (_, __, rules) => void seen.push(rules);
      await agentRun(h, request);
      return seen;
    };
    const { providedStack: _, ...plain } = CONTROL;
    const withStack = await rulesOf(CONTROL);
    expect(withStack).toEqual(await rulesOf(plain));
    // Relevé du 04/12, fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl.
    const december = JSON.parse(readFileSync(join(ROOT, "fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl"), "utf8").split("\n").find((line) => line.includes('"rules"'))!).rules;
    expect(withStack[0]).toMatchObject({ connect: december.connect, relay: { api: december.relay.api, upstream: december.relay.upstream, credential: december.relay.credential } });
  });
});

describe("--recover with a provided stack", () => {
  it("keeps the access log, then removes the containers of the stack and its network", async () => {
    const h0 = host();
    const logDir = mkdtempSync(join(tmpdir(), "mb-stack-log-"));
    writeFileSync(join(logDir, "archive.log"), "2026-12-15T10:00:00.000Z 8090 10.0.0.3 \"GET /accuse-de-remise HTTP/1.1\" 403 \"curl/8\"\n");
    const journalPath = join(h0.temp("mb-journal-"), "session.jsonl");
    const container = "agent-run-claude-code-without-framing-20261215t100000z";
    const state: RunState = { configuration: ID, run: "20261215T100000Z", mode: "control", phase: "agent", container, workDir: h0.temp("mb-work-"), journalPath, startedAt: "2026-12-15T10:00:00.000Z", runDir: `fixtures/control-runs/${ID}/20261215T100000Z`, recordDir: `fixtures/control-runs/${ID}/interruptions/20261215T100000Z`, configurationPath: `results/configurations/${ID}.json`, kit: configuration().kit, toolVersion: "2.1.332 (Claude Code)", benchCommit: "c0ffee", image: "migrabench-agent-claude-code", gateway: { name: `${container}-gateway`, network: `${container}-net`, logPath: join(h0.temp("mb-gw-"), "gateway.jsonl") }, providedStack: { names: [`${container}-application`, `${container}-archivage`], network: `${container}-net`, logDir, reportPath: join(h0.temp("mb-report-"), "provided-stack.txt") } };
    const h = host({ state });
    const result = (await recoverRun(h)) as { recordDir: string };
    expect(result).toMatchObject({ status: "done", outcome: { kind: "interrupted", signal: "unknown" } });
    expect(readFileSync(join(h.root, result.recordDir, "provided-stack/archive.log"), "utf8")).toContain("/accuse-de-remise");
    const removals = h.calls.filter((call) => /^(provided rm|gateway remove)/.test(call));
    expect(removals).toEqual([`provided rm ${container}-application`, `provided rm ${container}-archivage`, `gateway remove ${container}-gateway`]);
    expect(existsSync(logDir)).toBe(true);
  });

  it("removes what a launch killed before its state left, and its network", async () => {
    const h = host({ providedStack: { labeled: async () => ["agent-run-x-1-application"], state: async () => ({ running: true, oomKilled: false, networks: ["agent-run-x-1-net"] }) } });
    expect(await recoverRun(h)).toMatchObject({ status: "refused", problems: [expect.stringContaining("removed")] });
    expect(h.calls.filter((call) => /^(provided rm|gateway remove)/.test(call))).toEqual(["provided rm agent-run-x-1-application", "gateway remove agent-run-x-1-gateway"]);
  });
});
