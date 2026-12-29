// Un lancement cadré de bout en bout, sur un hôte factice (#312, spec 07 ;
// revue de conception et arbitrages de Karim du 15/12) : le kit dans /work,
// l'ordre des contrôles, les refus versionnés et ce qu'ils bloquent, la
// provenance, et un lancement sans cadrage inchangé.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentRun, recoverRun } from "../../../runner/agent-run/run.ts";
import { DOCKER_VM_FILE, FRAMING_KIT_CAMPAIGN, PROVIDED_STACK_IMAGES_FILE, skillListing } from "../../../runner/agent-run/framing.ts";
import type { Refusal, RunState } from "../../../runner/agent-run/host.ts";
import { type ConditionsReading, expectedConditions, readingCategory } from "../../../score/conditions.ts";
import { cited, sha256 } from "../../../shared/digest.ts";
import { ACCOUNT, type FakeHost, readJson, TOKEN, VM_OF_04_12 } from "./fake-host.ts";
import { CONTROL, CONTROL_ID, copy, COUNTED, DECEMBER_GATEWAY, DECEMBER_JOURNAL, FILES, FRAMED_ID, framedConfiguration, framedHost, type FramedOptions, framingCampaign, PLAIN, PLAIN_ID, PROBE_LOG, SKILLS } from "./framed-host.ts";

const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});
const host = (options: FramedOptions = {}) => (hosts.push(framedHost(options)), hosts.at(-1) as FakeHost);
const write = (h: FakeHost, path: string, content: string) => (mkdirSync(dirname(join(h.root, path)), { recursive: true }), writeFileSync(join(h.root, path), content));
const reading = (h: FakeHost, at = 0) => {
  const files = h.refusals[at]!.files;
  return JSON.parse(files[Object.keys(files).find((path) => path.endsWith("/conditions.json"))!]!) as ConditionsReading;
};
// Un relevé refusé tel qu'agent-run le verse, comme `refusedReadings` le relit.
const refusedReading = ({ files }: Refusal) => {
  const at = (name: string) => Object.entries(files).find(([path]) => path.endsWith(`/${name}`));
  const [path, text] = at("conditions.json")!;
  const probeGateway = at("probe-gateway.jsonl")?.[1];
  return { path, text, ...(probeGateway === undefined ? {} : { probeGateway }) };
};
const published = async (options: FramedOptions) => {
  const h = host(options);
  await agentRun(h, COUNTED);
  return refusedReading(h.refusals[0]!);
};
const launched = (h: FakeHost) => h.calls.filter((call) => /^(docker run|git start)/.test(call));
const BUSY = DECEMBER_GATEWAY.split("\n")[0]!;
const status = (code: number) => {
  const { served: _, usage: __, ...request } = JSON.parse(PROBE_LOG.split("\n")[1]!) as Record<string, unknown>;
  return `${BUSY}\n${JSON.stringify({ ...request, status: code, completed: false })}\n`;
};

describe("the framing kit in /work", () => {
  it("adds the skills under the folder of the tool, and the notice, to the copy and the brief, byte for byte", async () => {
    let seen: string[] = [];
    const h = host();
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      if (!launch.container.endsWith("-conditions")) {
        seen = readdirSync(launch.workDir).toSorted();
        for (const name of SKILLS) expect(readFileSync(join(launch.workDir, ".claude/skills", name, "SKILL.md"), "utf8")).toBe(readFileSync(join(h.root, "prompts/framing/skills", name, "SKILL.md"), "utf8"));
        expect(readFileSync(join(launch.workDir, "brief.md"), "utf8")).toBe(readFileSync(join(h.root, "prompts/as-is/brief.md"), "utf8"));
      }
      return run(launch);
    };
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "done", outcome: { kind: "run" } });
    expect(seen).toEqual([".claude", "brief.md", "legacy-app", "pile.md"]);
  });

  it("is given to the isolation probe: the exact listing, and the digest of each file of the skills (case 13)", async () => {
    const h = host();
    await agentRun(h, CONTROL);
    const probe = h.calls.find((call) => call.startsWith("docker probe ") && call.includes(" isolation "))!;
    expect(probe.endsWith(` .claude brief.md legacy-app pile.md  .claude ${skillListing(".claude/skills", FILES)}`)).toBe(true);
  });

  it("leaves a launch without framing as it was: same /work, same probe, no reading, nothing of the kit (witness of the issue)", async () => {
    const files: Record<string, string> = {};
    const h = host();
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      for (const entry of readdirSync(launch.workDir, { recursive: true, withFileTypes: true })) if (entry.isFile()) files[join(entry.parentPath, entry.name).slice(launch.workDir.length + 1)] = readFileSync(join(entry.parentPath, entry.name), "utf8");
      return run(launch);
    };
    const result = (await agentRun(h, PLAIN)) as { status: string; runDir: string };
    expect(result.status).toBe("done");
    expect(files).toEqual({ "brief.md": readFileSync(join(h.root, "prompts/as-is/brief.md"), "utf8"), ...Object.fromEntries(h.legacyCopy().map(({ path, content }) => [`legacy-app/${path}`, content])) });
    expect(h.calls.filter((call) => /^(provided|docker conditions)/.test(call))).toEqual([]);
    // Les sept arguments de décembre, sans un de plus.
    expect(h.calls.find((call) => call.includes(" isolation "))!.endsWith(`${h.root} ${h.machine.home} ${h.machine.user}  api.anthropic.com`)).toBe(true);
    const record = readJson<Record<string, unknown>>(h, `${result.runDir}/provenance/agent-run.json`);
    expect(Object.keys(record)).not.toEqual(expect.arrayContaining(["conditions"]));
    expect(record).not.toHaveProperty("framingKit");
    expect(record["docker"]).toEqual({ vmMemoryBytes: VM_OF_04_12.memoryBytes, desktop: VM_OF_04_12.desktop });
    expect(existsSync(join(h.root, result.runDir, "provenance/conditions.json"))).toBe(false);
  });
});

// Le témoin de compte (spec 07, modification du 29/12/2026) : sans cadrage,
// contrôlé comme un lancement cadré.
describe("the account witness, a control run without framing whose conditions are checked", () => {
  const WITNESS = { ...PLAIN, configuration: "fixtures/control-runs/claude-code-account-witness.json" };
  const witnessHost = (options: FramedOptions = {}, change: object = {}) => {
    const h = host(options);
    write(h, WITNESS.configuration, JSON.stringify({ ...(JSON.parse(readFileSync(WITNESS.configuration, "utf8")) as object), ...change }));
    return h;
  };

  it("versions its conforming reading, without skills, notice nor provided stack", async () => {
    let seen: string[] = [];
    const h = witnessHost();
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      if (!launch.container.endsWith("-conditions")) seen = readdirSync(launch.workDir).toSorted();
      return run(launch);
    };
    const { runDir } = (await agentRun(h, WITNESS)) as { runDir: string };
    expect(seen).toEqual(["brief.md", "legacy-app"]);
    expect(h.calls.filter((call) => call.startsWith("provided run"))).toEqual([]);
    const at = (name: string) => readFileSync(join(h.root, runDir, "provenance", name), "utf8");
    const record = JSON.parse(at("agent-run.json")) as Record<string, unknown>;
    expect(record).toMatchObject({ mode: "control", docker: { ncpu: 14 }, serviceTiers: ["standard"], conditions: { file: "conditions.json", digest: cited(sha256(at("conditions.json"))) } });
    expect(record).not.toHaveProperty("framingKit");
    expect(record).not.toHaveProperty("providedStack");
    const found = JSON.parse(at("conditions.json")) as ConditionsReading;
    expect(found).toMatchObject({ configuration: "claude-code-account-witness", outcome: "conforming", probe: { gateway: { digest: cited(sha256(at("probe-gateway.jsonl"))) } } });
    expect(found.conditions).toHaveLength(13);
    expect(h.calls.find((call) => call.includes(" isolation "))!.endsWith(`${h.root} ${h.machine.home} ${h.machine.user}  api.anthropic.com`)).toBe(true);
  });

  it("gives its agent the environment of a launch without framing", async () => {
    const environment = (h: FakeHost) => h.calls.find((call) => call.startsWith("docker run "))!.match(/ -e \S+/g);
    const [witness, plain] = [witnessHost(), host()];
    await agentRun(witness, WITNESS);
    await agentRun(plain, PLAIN);
    expect(environment(witness)).toEqual(environment(plain));
  });

  it.each([
    ["another version of the tool", { toolVersion: "2.1.333 (Claude Code)" }, "toolVersion"],
    ["another image", { image: { present: true, id: "sha256:other", dockerfileDigest: "sha256:other" } }, "image"],
    ["another served model", { minimalPrompt: [PROBE_LOG.replaceAll('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"')] }, "servedModels"],
  ])("is refused before the agent, its reading versioned, on %s (witness)", async (_, options, name) => {
    const h = witnessHost(options);
    expect(await agentRun(h, WITNESS)).toMatchObject({ status: "refused", problems: [expect.stringContaining(name), expect.stringContaining("whose pull request is open")] });
    expect(reading(h).outcome).toBe("deviation");
    expect(launched(h)).toEqual([]);
  });

  it("is refused while a refused reading is not merged", async () => {
    const h = witnessHost({ minimalPrompt: [status(429), PROBE_LOG] });
    await agentRun(h, WITNESS);
    expect(await agentRun(h, WITNESS)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is not merged: merge its pull request")] });
  });

  it("is refused on another kit than the one of December", async () => {
    expect(await agentRun(witnessHost(), { ...WITNESS, kit: "fixtures/trial-kit" })).toMatchObject({ status: "refused", problems: [expect.stringContaining("takes the kit prompts/as-is")] });
  });

  it.each(["true", false, null, 1])("is refused before any call when the field is written %s: it would launch unchecked (witness)", async (checkConditions) => {
    const h = witnessHost({}, { checkConditions });
    expect(await agentRun(h, WITNESS)).toMatchObject({ status: "refused", problems: [expect.stringContaining("checkConditions")] });
    expect(h.calls).toEqual([]);
  });

  it("is refused as a counted run: only a control run asks for it", async () => {
    const h = witnessHost();
    write(h, `results/configurations/${PLAIN_ID}.json`, JSON.stringify({ ...readJson<object>(h, `results/configurations/${PLAIN_ID}.json`), checkConditions: true }));
    expect(await agentRun(h, { mode: "counted", configuration: PLAIN_ID, run: "run-06" })).toMatchObject({ status: "refused", problems: [expect.stringContaining("checkConditions")] });
  });
});

describe("the order of the checks (case 7)", () => {
  it("reads the machine, starts the stack and its probes, sends the minimal prompt, then creates the branch and starts the agent", async () => {
    const h = host();
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "done", outcome: { kind: "run" }, runDir: `candidates/${FRAMED_ID}/run-01` });
    const steps = h.calls.filter((call) => /^(lock acquire|provided run|docker probe stack|docker conditions|git start|docker run)/.test(call)).map((call) => call.split(" ").slice(0, 2).join(" "));
    expect(steps).toEqual(["lock acquire", "provided run", "provided run", "docker probe", "docker conditions", "git start", "docker run"]);
  });

  it("sends the versioned prompt with the options, the limits and the environment of the agent, on another network", async () => {
    const h = host();
    await agentRun(h, CONTROL);
    const args = (start: string) => h.calls.find((call) => call.startsWith(start))!;
    const [sent, agent] = [args("docker conditions "), args("docker run ")];
    expect(sent).toContain(` claude -p ${readFileSync(join(h.root, "prompts/framing/minimal-prompt.md"), "utf8")} --model claude-sonnet-5-5 --effort high `);
    const environment = (call: string) => call.match(/ -e \S+/g);
    expect(environment(sent)).toEqual(environment(agent));
    expect(environment(sent)).toContain(" -e NO_PROXY=gateway,application,archivage");
    const limits = (call: string) => /--memory \d+ --pids-limit \d+/.exec(call)?.[0];
    expect(limits(sent)).toBe(limits(agent));
    expect(/--network (\S+)/.exec(sent)?.[1]).not.toBe(/--network (\S+)/.exec(agent)?.[1]);
  });
});

// Relecture Gemini de #337.
describe("a configuration without framing that declares a framing kit (review of #337)", () => {
  it.each(["without-framing", "framed", undefined])("is refused before any call to Docker, with framing %s (witness)", async (framing) => {
    const h = host();
    const { framing: _, ...file } = framedConfiguration(CONTROL_ID);
    write(h, CONTROL.configuration, JSON.stringify({ ...file, ...(framing === undefined ? {} : { framing }) }));
    let calls = 0;
    const image = h.docker.image;
    h.docker.image = async (name) => ((calls += 1), image(name));
    expect(await agentRun(h, CONTROL)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is without framing and declares a framing kit")] });
    expect(calls).toBe(0);
    expect(h.calls).toEqual([]);
  });
});

describe("the environment of the tool (case 11)", () => {
  it("is the one of a launch without framing, but for NO_PROXY", async () => {
    const environment = async (request: typeof CONTROL) => {
      const h = host();
      await agentRun(h, request);
      return [...h.calls.find((call) => call.startsWith("docker run "))!.matchAll(/ -e (\S+)/g)].map((match) => match[1]!);
    };
    const [framed, plain] = [await environment(CONTROL), await environment(PLAIN)];
    const others = (list: string[]) => list.filter((entry) => !entry.startsWith("NO_PROXY="));
    expect(others(plain).length).toBeGreaterThan(0);
    expect(others(framed)).toEqual(others(plain));
    expect(plain).toContain("NO_PROXY=gateway");
    expect(framed).toContain("NO_PROXY=gateway,application,archivage");
  });
});

describe("a conforming launch", () => {
  it("versions its reading, the log of its probe, the framing kit and the processors, and the score reads it", async () => {
    const h = host();
    const { runDir } = (await agentRun(h, COUNTED)) as { runDir: string };
    const at = (name: string) => readFileSync(join(h.root, runDir, "provenance", name), "utf8");
    const record = JSON.parse(at("agent-run.json")) as Record<string, unknown>;
    expect(record).toMatchObject({ format: "agent-run/1", framingKit: framedConfiguration(FRAMED_ID).framingKit, docker: { ncpu: 14 }, conditions: { file: "conditions.json", digest: cited(sha256(at("conditions.json"))) } });
    const found = JSON.parse(at("conditions.json")) as ConditionsReading;
    expect(found).toMatchObject({ configuration: FRAMED_ID, launch: "run-01", outcome: "conforming", probe: { gateway: { file: "probe-gateway.jsonl", digest: cited(sha256(at("probe-gateway.jsonl"))) } } });
    const december = (JSON.parse(readFileSync(join(h.root, `results/configurations/${PLAIN_ID}.json`), "utf8")) as { runs: string[] }).runs.map((path) => ({ path, record: readFileSync(join(h.root, path, "provenance/agent-run.json"), "utf8"), gateway: readFileSync(join(h.root, path, "provenance/gateway.jsonl"), "utf8") }));
    expect(readingCategory(found, expectedConditions(december, { dockerVm: { ncpu: 14 } }))).toBe("conforming");
    expect(h.refusals).toEqual([]);
  });

  it("records the digest of the Dockerfile read on the image, not the one of the disk (review of #337, witness)", async () => {
    const h = host();
    const path = "runner/agents/claude-code/Dockerfile";
    write(h, path, `${readFileSync(join(h.root, path), "utf8")}# modifié après la construction\n`);
    const { runDir } = (await agentRun(h, COUNTED)) as { runDir: string };
    const found = readJson<ConditionsReading>(h, `${runDir}/provenance/conditions.json`).conditions.find(({ name }) => name === "image")!.found;
    expect(readJson<{ image: object }>(h, `${runDir}/provenance/agent-run.json`).image).toMatchObject(found as object);
  });

  it("cites its reading in the record of an interruption, at the root of its folder", async () => {
    const h = host({ agent: { during: (fake) => fake.emit("SIGINT") } });
    const { recordDir } = (await agentRun(h, COUNTED)) as { recordDir: string };
    expect(readJson<Record<string, unknown>>(h, `${recordDir}/interruption.json`)).toMatchObject({ framingKit: framedConfiguration(FRAMED_ID).framingKit, docker: { ncpu: 14 }, conditions: { file: "conditions.json", digest: cited(sha256(readFileSync(join(h.root, recordDir, "conditions.json")))) } });
    expect(existsSync(join(h.root, recordDir, "probe-gateway.jsonl"))).toBe(true);
  });

  it("keeps its reading when agent-run is killed during the agent", async () => {
    const h = host();
    let state: RunState | undefined;
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      if (!launch.container.endsWith("-conditions")) state = structuredClone(h.state.read());
      return run(launch);
    };
    await agentRun(h, COUNTED);
    h.state.write(state!);
    const { recordDir } = (await recoverRun(h)) as { recordDir: string };
    expect(readJson<Record<string, unknown>>(h, `${recordDir}/interruption.json`)).toMatchObject({ conditions: { file: "conditions.json" }, docker: { ncpu: 14 } });
  });

  it("is a control run too, whose ceiling is its safety ceiling, not compared (case 9)", async () => {
    const h = host();
    const { runDir } = (await agentRun(h, CONTROL)) as { runDir: string };
    expect(readJson<{ ceilingMs: number }>(h, `${runDir}/provenance/agent-run.json`).ceilingMs).toBe(4 * 3_600_000);
    expect(readJson<ConditionsReading>(h, `${runDir}/provenance/conditions.json`).outcome).toBe("conforming");
  });
});

describe("a deviation", () => {
  it("is versioned on its own branch before any stack, minimal prompt, run name or agent (witness)", async () => {
    const h = host({ toolVersion: "2.1.333 (Claude Code)" });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringMatching(/deviation.*toolVersion/s), expect.stringContaining("whose pull request is open")] });
    expect(h.refusals).toHaveLength(1);
    expect(h.refusals[0]!.branch).toMatch(/^conditions\/claude-code-with-framing-\d{8}T\d{6}Z$/);
    expect(Object.keys(h.refusals[0]!.files)).toEqual([expect.stringMatching(/^results\/conditions\/claude-code-with-framing\/\d{8}T\d{6}Z\/conditions\.json$/)]);
    expect(reading(h)).toMatchObject({ outcome: "deviation", launch: "run-01" });
    expect(h.calls.filter((call) => /^(lock|stack|provided|docker (run|probe|conditions)|git start)/.test(call))).toEqual([]);
  });

  it.each([
    ["the image, even built from another Dockerfile", { image: { present: true, id: "sha256:other", dockerfileDigest: "sha256:other" } }, "image"],
    ["the memory of the VM", { vm: { ...VM_OF_04_12, memoryBytes: 8212692992, ncpu: 14 } }, "dockerVm"],
    ["the processors of the VM", { vm: { ...VM_OF_04_12, ncpu: 12 } }, "dockerVm"],
    ["Docker Desktop", { vm: { ...VM_OF_04_12, desktop: "Docker Desktop 4.56.0 (214000)", ncpu: 14 } }, "dockerDesktop"],
  ])("is versioned, never a plain refusal, for %s (witness)", async (_, options, name) => {
    const h = host(options);
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining(name), expect.stringContaining("whose pull request is open")] });
    expect(reading(h).outcome).toBe("deviation");
  });

  it("is versioned for another copy of the legacy or another prompt (witnesses)", async () => {
    const copied = host();
    copied.legacyCopy = () => [...copy, { path: "extra.txt", content: "x" }];
    await agentRun(copied, COUNTED);
    const prompted = host();
    write(prompted, "prompts/as-is/prompt.md", "Autre prompt.\n");
    await agentRun(prompted, COUNTED);
    for (const h of [copied, prompted]) expect(reading(h).outcome).toBe("deviation");
  });

  it("of the served model stops before the agent, with the log of the probe (witness)", async () => {
    const h = host({ minimalPrompt: [PROBE_LOG.replaceAll('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"')] });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("servedModels"), expect.stringContaining("whose pull request is open")] });
    expect(reading(h).outcome).toBe("deviation");
    const files = h.refusals[0]!.files;
    const log = files[Object.keys(files).find((path) => path.endsWith("/probe-gateway.jsonl"))!]!;
    expect(cited(sha256(log))).toBe(reading(h).probe!.gateway.digest);
    expect(launched(h)).toEqual([]);
    // La pile et les passerelles sont retirées, la pile de mesure relancée.
    expect(h.calls.filter((call) => call.startsWith("provided rm")).length).toBeGreaterThanOrEqual(2);
    expect(h.calls.slice(-2)).toEqual(["stack up", "lock release"]);
  });

  it("of a control run goes beside the control runs, and closes the reuse too (case 9)", async () => {
    const h = host({ toolVersion: "2.1.333 (Claude Code)" });
    await agentRun(h, CONTROL);
    expect(Object.keys(h.refusals[0]!.files)[0]).toMatch(new RegExp(`^fixtures/control-runs/${CONTROL_ID}/conditions/\\d{8}T\\d{6}Z/conditions\\.json$`));
  });

  it("merged on main refuses every framed launch, even with every condition restored, and no launch without framing (witness of the issue)", async () => {
    const refusedReadings = [await published({ toolVersion: "2.1.333 (Claude Code)" })];
    for (const request of [COUNTED, CONTROL]) {
      const h = host({ refusedReadings });
      expect(await agentRun(h, request)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is a deviation: every framed launch is refused, even once the condition is restored")] });
      expect(h.refusals).toEqual([]);
      expect(h.calls).toEqual([]);
    }
    expect(await agentRun(host({ refusedReadings }), PLAIN)).toMatchObject({ status: "done" });
  });

  it("is not lost when its publication fails: the refusal says where it is", async () => {
    const h = host({ toolVersion: "2.1.333 (Claude Code)", publishFails: true });
    const result = (await agentRun(h, COUNTED)) as { status: string; problems: string[] };
    expect(result.status).toBe("refused");
    const kept = /kept in (\S+)/.exec(result.problems.join("\n"))?.[1] as string;
    expect(JSON.parse(readFileSync(join(kept, "conditions.json"), "utf8"))).toMatchObject({ outcome: "deviation" });
  });
});

describe("an unverified reading", () => {
  it.each([
    ["429", status(429), []],
    ["401", status(401), []],
    ["503 three times", status(503), [60_000, 60_000]],
    ["another service tier", PROBE_LOG.replace('"service_tier":"standard"', '"service_tier":"priority"'), []],
  ])("on a %s is versioned, and stops before the agent (witness)", async (_, log, waits) => {
    const h = host({ minimalPrompt: [log] });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("unverified"), expect.stringContaining("whose pull request is open")] });
    expect(reading(h).outcome).toBe("unverified");
    expect(h.waits).toEqual(waits);
    expect(launched(h)).toEqual([]);
  });

  it("blocks until its pull request is merged, then lets the next launch go (witness)", async () => {
    const h = host({ minimalPrompt: [status(429), PROBE_LOG] });
    await agentRun(h, COUNTED);
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is not merged: merge its pull request")] });
    expect(h.refusals).toHaveLength(1);
    const [refusal] = h.refusals.splice(0);
    h.repo.refusedReadings = () => [refusedReading(refusal!)];
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "done" });
  });

  it("without the minimal prompt when a local condition cannot be read (contract with the score)", async () => {
    const h = host({ vm: VM_OF_04_12 });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused" });
    expect(reading(h)).toMatchObject({ outcome: "unverified" });
    expect(reading(h)).not.toHaveProperty("probe");
    expect(h.calls.filter((call) => call.startsWith("docker conditions"))).toEqual([]);
  });

  it("is refused without a reading when no gateway of the minimal prompt ever starts: the score could not evaluate it", async () => {
    const h = host({ minimalPrompt: [new Error("docker network create failed")] });
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("no log of the minimal prompt")] });
    expect(h.refusals).toEqual([]);
    expect(launched(h)).toEqual([]);
  });

  it("never versions a secret nor the account", async () => {
    const leaky = status(429).replace('"completed":false', `"completed":false,"upstreamError":"${TOKEN} ${ACCOUNT}"`);
    const h = host({ minimalPrompt: [leaky] });
    await agentRun(h, COUNTED);
    const text = JSON.stringify(h.refusals);
    expect(text).toContain("<OAUTH_TOKEN>");
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(ACCOUNT);
  });
});

describe("the category of a refused reading, computed again (review of #337)", () => {
  const other = PROBE_LOG.replaceAll('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"');
  const change = (from: Awaited<ReturnType<typeof published>>, edit: (value: ConditionsReading) => void) => {
    const value = JSON.parse(from.text) as ConditionsReading;
    edit(value);
    return { ...from, text: JSON.stringify(value) };
  };
  const launch = async (refused: Awaited<ReturnType<typeof published>>) => agentRun(host({ refusedReadings: [refused] }), COUNTED);

  it("is a deviation whatever the reading says (witness)", async () => {
    const refused = await published({ toolVersion: "2.1.333 (Claude Code)" });
    expect(await launch(change(refused, (value) => (value.outcome = "unverified")))).toMatchObject({ status: "refused", problems: [expect.stringContaining("is a deviation")] });
  });

  it("is a deviation when only the log of the probe shows the other model (witness)", async () => {
    const refused = await published({ minimalPrompt: [other] });
    const silent = change(refused, (value) => {
      value.outcome = "unverified";
      for (const entry of value.conditions) if (entry.name === "servedModels") delete entry.found;
    });
    expect(await launch(silent)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is a deviation")] });
  });

  it("is a deviation when only the reading names the other model (witness)", async () => {
    const refused = await published({ minimalPrompt: [PROBE_LOG.replace('"service_tier":"standard"', '"service_tier":"priority"')] });
    const named = change(refused, (value) => (value.conditions.find(({ name }) => name === "servedModels")!.found = ["claude-haiku-5-5"]));
    expect(await launch(named)).toMatchObject({ status: "refused", problems: [expect.stringContaining("is a deviation")] });
  });

  it.each<[string, (from: Awaited<ReturnType<typeof published>>) => Awaited<ReturnType<typeof published>>]>([
    ["says deviation, where its values make it unverified", (from) => change(from, (value) => (value.outcome = "deviation"))],
    ["cites the log of a probe that is not there", ({ path, text }) => ({ path, text })],
    ["has no conditions", (from) => change(from, (value) => Reflect.deleteProperty(value, "conditions"))],
  ])("refuses a reading that %s (witness)", async (_, edit) => {
    expect(await launch(edit(await published({ minimalPrompt: [status(429)] })))).toMatchObject({ status: "refused", problems: [expect.stringContaining("cannot be read")] });
  });
});

describe("the refusals without a reading, which leave the reuse open", () => {
  it.each<[string, FramedOptions, (h: FakeHost) => void, RegExp]>([
    ["another framing kit (case 10)", { framingFiles: { ...FILES, notice: "sha256:other" } }, () => {}, /^framing kit, notice/],
    ["a branch of refusal not merged", { pendingRefusals: ["conditions/x-1"] }, () => {}, /conditions\/x-1 is not merged/],
    ["GitHub silent", { githubDown: true }, () => {}, /cannot be read.*could not resolve host/],
    ["a substituted framed run (case 5)", { framedDeviations: [`candidates/${FRAMED_ID}/run-01`] }, () => {}, /another version of the tool, a deviation/],
    ["no reading of the Docker VM", {}, (h) => rmSync(join(h.root, DOCKER_VM_FILE)), /--record-docker-vm/],
    ["a campaign that differs from the reading of the Docker VM (case 12)", {}, (h) => write(h, FRAMING_KIT_CAMPAIGN, framingCampaign({ dockerVm: { ...VM_OF_04_12, ncpu: 12 } })), /12.*14/],
    ["no campaign file of the framing kit", {}, (h) => rmSync(join(h.root, FRAMING_KIT_CAMPAIGN)), /prompts\/framing\/campaign\.json/],
    ["no image of the provided stack", {}, (h) => rmSync(join(h.root, PROVIDED_STACK_IMAGES_FILE)), /provided-stack-images\.json/],
    ["a token missing", { env: { MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT } }, () => {}, /CLAUDE_CODE_OAUTH_TOKEN is not set/],
  ])("%s (witness)", async (_, options, change, message) => {
    const h = host(options);
    change(h);
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringMatching(message)] });
    expect(h.refusals).toEqual([]);
    expect(h.calls.filter((call) => /^(lock|stack|provided|docker)/.test(call))).toEqual([]);
  });

  it("a control run on another kit than prompts/as-is: a mistyped folder never closes the reuse", async () => {
    const h = host();
    expect(await agentRun(h, { ...CONTROL, kit: "fixtures/dev-kit" })).toMatchObject({ status: "refused", problems: [expect.stringContaining("prompts/as-is")] });
    expect(h.refusals).toEqual([]);
    expect(await agentRun(h, { ...CONTROL, kit: "prompts/as-is/" })).toMatchObject({ status: "done" });
  });

  it("five runs that do not agree (witness of the issue)", async () => {
    const h = host();
    const path = `candidates/${PLAIN_ID}/run-05/provenance/agent-run.json`;
    write(h, path, readFileSync(join(h.root, path), "utf8").replace('"effort": "high"', '"effort": "medium"'));
    expect(await agentRun(h, COUNTED)).toMatchObject({ status: "refused", problems: [expect.stringContaining("do not agree on effort")] });
    expect(h.refusals).toEqual([]);
  });

  it("a signal during the minimal prompt: nothing recorded, the agent never starts", async () => {
    const h = host();
    const run = h.docker.runAgent;
    h.docker.runAgent = async (launch) => {
      if (launch.container.endsWith("-conditions")) h.emit("SIGINT");
      return run(launch);
    };
    expect(await agentRun(h, COUNTED)).toEqual({ status: "aborted", signal: "SIGINT" });
    expect(h.refusals).toEqual([]);
    expect(launched(h)).toEqual([]);
  });
});

describe("the version of the tool in the session (case 5)", () => {
  it("different from December, makes the run substituted, a deviation (witness)", async () => {
    const h = host({ agent: { journal: DECEMBER_JOURNAL.replaceAll('"claude_code_version":"2.1.332"', '"claude_code_version":"2.1.333"') } });
    const result = await agentRun(h, COUNTED);
    expect(result).toMatchObject({ status: "done", outcome: { kind: "substituted", toolVersion: "2.1.333" } });
    expect(readJson<{ substituted: string[] }>(h, `results/configurations/${FRAMED_ID}.json`).substituted).toEqual([`candidates/${FRAMED_ID}/run-01`]);
    expect(h.printed.join("\n")).toContain("every framed launch is now refused");
  });

  it("absent from the session is said unverified, never passed in silence (review of #312, witness)", async () => {
    const h = host({ agent: { journal: DECEMBER_JOURNAL.replaceAll('"claude_code_version":"2.1.332",', "").replaceAll(',"claude_code_version":"2.1.332"', "") } });
    const { runDir } = (await agentRun(h, COUNTED)) as { runDir: string };
    expect(readJson<Record<string, unknown>>(h, `${runDir}/provenance/agent-run.json`)).toMatchObject({ sessionVersion: { expected: "2.1.332", found: "unverified" } });
    expect(h.printed.join("\n")).toContain("shows no version of the tool, unverified");
  });

  it.each([
    ["another model", { gatewayLog: DECEMBER_GATEWAY.replaceAll('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"') }, {}, { models: expect.arrayContaining(["claude-haiku-5-5"]) }],
    ["another version", {}, { journal: DECEMBER_JOURNAL.replaceAll("2.1.332", "2.1.333") }, { toolVersion: "2.1.333" }],
  ])("or the model: a run interrupted after %s keeps its cause and records the deviation (review of #312, witness)", async (_, options, agent, deviation) => {
    const h = host({ ...options, agent: { ...agent, during: (fake) => fake.emit("SIGINT") } });
    const result = (await agentRun(h, COUNTED)) as { recordDir: string };
    expect(result).toMatchObject({ outcome: { kind: "interrupted" } });
    expect(readJson<Record<string, unknown>>(h, `${result.recordDir}/interruption.json`)).toMatchObject({ cause: "interrupted", deviation });
    expect(h.printed.join("\n")).toContain("every framed launch is now refused");
  });

  // Relecture Gemini de #337 : aucune requête n'est allée à son terme.
  const cut = (served: string) => {
    const [started = "", answered = ""] = PROBE_LOG.split("\n");
    return `${started}\n${JSON.stringify({ ...(JSON.parse(answered) as object), completed: false, served })}\n`;
  };
  it.each([
    ["another model", "claude-haiku-5-5", { models: ["claude-haiku-5-5"] }],
    ["the declared model", "claude-sonnet-5-5", undefined],
  ])("or the model: a run interrupted during its first answer, served by %s (review of #337, witness)", async (_, served, deviation) => {
    const h = host({ gatewayLog: cut(served), agent: { during: (fake) => fake.emit("SIGINT") } });
    const { recordDir } = (await agentRun(h, COUNTED)) as { recordDir: string };
    const record = readJson<Record<string, unknown>>(h, `${recordDir}/interruption.json`);
    expect(record["cause"]).toBe("interrupted");
    expect(record["deviation"]).toEqual(deviation);
  });

  it("different service tier during the run is recorded and shown, neither a deviation nor a substitution (case 6)", async () => {
    const h = host({ gatewayLog: DECEMBER_GATEWAY.replace('"service_tier":"standard"', '"service_tier":"priority"') });
    const result = (await agentRun(h, COUNTED)) as { runDir: string };
    expect(result).toMatchObject({ outcome: { kind: "run" } });
    expect(readJson<{ serviceTiers: unknown }>(h, `${result.runDir}/provenance/agent-run.json`).serviceTiers).toEqual(["priority", "standard"]);
    expect(h.printed.join("\n")).toContain("service tiers priority, standard");
  });
});
