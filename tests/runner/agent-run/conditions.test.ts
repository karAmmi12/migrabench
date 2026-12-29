// Le contrôle des conditions d'un lancement cadré (#312, spec 07 ; revue de
// conception, cas 1 à 4, 9 et 12, arbitrages de Karim du 15/12).
//
// Fixtures copiées de vrais relevés, jamais tapées :
// - valeurs attendues : provenance des cinq runs de chaque outil sous
//   candidates/, versionnés le 09 et le 10/12 ;
// - journal du prompt minimal : la ligne 1 et des requêtes des vrais
//   gateway.jsonl de ces runs (200 de run-02 ; 429 et 503 d'Antigravity CLI,
//   run-03). La réponse 401 et le refus de la passerelle, absents des dix
//   runs, sont construits sur la même requête, statut et champs de réponse
//   changés.
import { existsSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { conditionsReading, expectedOf, type LocalConditions, minimalPrompt, readLocalConditions } from "../../../runner/agent-run/conditions.ts";
import { ANTIGRAVITY_CLI } from "../../../runner/agents/antigravity-cli.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import type { AgentAdapter } from "../../../runner/agents/adapter.ts";
import type { ConfigurationFile } from "../../../score/configuration.ts";
import { CONDITION_NAMES, type ConditionName, type ConditionValues } from "../../../score/conditions.ts";
import { ROOT } from "../../../shared/root.ts";
import { type FakeHost, fakeHost, type FakeOptions, VM_OF_04_12 } from "./fake-host.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const DECEMBER = [["claude-code", CLAUDE_CODE], ["antigravity-cli", ANTIGRAVITY_CLI]] as const;
const configurationOf = (tool: string) => JSON.parse(read(`results/configurations/${tool}-without-framing.json`)) as ConfigurationFile;
const VM = { ...VM_OF_04_12, ncpu: 14 };

const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

// Un hôte qui a les dix vrais runs de décembre et leurs configurations.
function host(options: FakeOptions = {}): FakeHost {
  const h = fakeHost({ vm: VM, ...options });
  hosts.push(h);
  for (const tool of ["claude-code", "antigravity-cli"]) {
    writeFileSync(join(h.root, `results/configurations/${tool}-without-framing.json`), read(`results/configurations/${tool}-without-framing.json`));
    for (const run of configurationOf(tool).runs) {
      mkdirSync(dirname(join(h.root, run)), { recursive: true });
      cpSync(join(ROOT, run, "provenance"), join(h.root, run, "provenance"), { recursive: true });
    }
  }
  return h;
}
const RUN_5 = "candidates/claude-code-without-framing/run-05/provenance";
function edit(h: FakeHost, path: string, change: (text: string) => string): void {
  writeFileSync(join(h.root, path), change(readFileSync(join(h.root, path), "utf8")));
}

describe("the expected values (cases 1 and 2)", () => {
  it.each(DECEMBER)("are read in the five runs of %s of the AS-IS campaign, the version of its sessions included", (tool, adapter) => {
    const { values, sessionVersion } = expectedOf(host().root, adapter, 14);
    const record = JSON.parse(read(`candidates/${tool}-without-framing/run-01/provenance/agent-run.json`));
    expect(values.toolVersion).toBe(record.toolVersion);
    expect(values.image).toEqual({ id: record.image.id, dockerfileDigest: record.image.dockerfileDigest });
    expect(values.dockerVm).toEqual({ memoryBytes: record.docker.vmMemoryBytes, ncpu: 14 });
    expect(values.servedModels).toEqual([record.model]);
    expect(record.toolVersion).toContain(sessionVersion);
  });

  it("refuse a number of runs other than five (witness)", () => {
    const h = host();
    edit(h, "results/configurations/claude-code-without-framing.json", (text) => JSON.stringify({ ...JSON.parse(text), runs: JSON.parse(text).runs.slice(0, 4) }));
    expect(() => expectedOf(h.root, CLAUDE_CODE, 14)).toThrow("claude-code-without-framing has 4 runs, where the expected conditions are read in five");
  });

  it("refuse runs that are not those of the AS-IS campaign (witness)", () => {
    const h = host();
    edit(h, "results/configurations/claude-code-without-framing.json", (text) => JSON.stringify({ ...JSON.parse(text), campaign: "results/campaigns/other.json" }));
    expect(() => expectedOf(h.root, CLAUDE_CODE, 14)).toThrow("0 configurations without framing of claude-code");
  });

  it("refuse five runs that do not agree, on a condition or on the version of the session (witnesses)", () => {
    const image = host();
    edit(image, `${RUN_5}/agent-run.json`, (text) => text.replace(/"id": "sha256:[0-9a-f]+"/, `"id": "sha256:${"0".repeat(64)}"`));
    expect(() => expectedOf(image.root, CLAUDE_CODE, 14)).toThrow("The runs without framing do not agree on image");
    const session = host();
    edit(session, `${RUN_5}/session.jsonl`, (text) => text.replaceAll('"claude_code_version":"2.1.332"', '"claude_code_version":"2.1.333"'));
    expect(() => expectedOf(session.root, CLAUDE_CODE, 14)).toThrow("The sessions of the runs without framing do not give one version of claude-code: 2.1.332, 2.1.333");
  });

  it("refuse more than one served model or service tier over all the answers 200 of the five runs (witnesses)", () => {
    for (const [from, to, name] of [['"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"', "servedModels"], ['"service_tier":"standard"', '"service_tier":"priority"', "serviceTiers"]] as const) {
      const h = host();
      for (const run of configurationOf("claude-code").runs) edit(h, `${run}/provenance/gateway.jsonl`, (text) => text.replace(from, to));
      expect(() => expectedOf(h.root, CLAUDE_CODE, 14), name).toThrow(`The runs without framing give 2 values of ${name}`);
    }
  });
});

const expected = (adapter: AgentAdapter = CLAUDE_CODE) => expectedOf(ROOT, adapter, 14).values;
const kitOf = (tool = "claude-code") => configurationOf(tool).kit;
const imageOf = (values: ConditionValues) => ({ present: true, ...(values.image as { id: string; dockerfileDigest: string }) });
const rulesOf = (adapter: AgentAdapter, file: ConfigurationFile) => adapter.network!(file, "").rules;
const localOf = (h: FakeHost, { control = false, configuration = configurationOf("claude-code"), kit = () => kitOf(), rules = rulesOf(CLAUDE_CODE, configurationOf("claude-code")) } = {}) =>
  readLocalConditions(h, { adapter: CLAUDE_CODE, configuration, kit, rules, ceilingMs: control ? undefined : 3_600_000 });
const readingOf = (local: LocalConditions, log?: string, control = false) => conditionsReading({ configuration: "claude-code-with-framing", launch: "run-01", checkedAt: "2026-12-23T10:00:00.000Z", expected: expected(), local, control, ...(log === undefined ? {} : { probe: { log, attempts: [{ at: "2026-12-23T10:00:00.000Z", result: "read" }] } }) });

const CLAUDE_LOG = read("candidates/claude-code-without-framing/run-02/provenance/gateway.jsonl");
const [STARTED = "", ...REST] = CLAUDE_LOG.trim().split("\n");
const ANSWERED = REST.find((line) => line.includes('"status":200')) as string;
const google = (status: number) => read("candidates/antigravity-cli-without-framing/run-03/provenance/gateway.jsonl").split("\n").find((line) => line.includes(`"status":${status}`)) as string;
const request = (change: Record<string, unknown>) => {
  const { served: _, usage: __, ...rest } = JSON.parse(ANSWERED) as Record<string, unknown>;
  return JSON.stringify({ ...rest, ...change });
};
const log = (...lines: string[]) => `${[STARTED, ...lines].join("\n")}\n`;
const LOGS = { ok: log(ANSWERED), quota: log(google(429)), unavailable: log(google(503)), token: log(request({ status: 401, completed: false })), refused: log(request({ status: 403, allowed: false, refusal: "field service_plan is not relayed", completed: false })) };

describe("the conditions read on the machine", () => {
  const conforming = () => host({ image: imageOf(expected()), toolVersion: expected().toolVersion as string });

  it("conform on the machine of December, each with the time of its reading", async () => {
    const h = conforming();
    const reading = readingOf(await localOf(h), LOGS.ok);
    expect(reading.outcome).toBe("conforming");
    expect(reading.conditions.map(({ name }) => name)).toEqual([...CONDITION_NAMES]);
    for (const { name, found, expected: wanted, attempts } of reading.conditions) {
      expect(found, name).toEqual(wanted);
      expect(attempts, name).toEqual([{ at: expect.stringMatching(/^2026-12-/), result: "read" }]);
    }
    expect(h.waits).toEqual([]);
  });

  // Un témoin par condition lue avant la sonde (critère de l'issue).
  const other = "sha256:" + "0".repeat(64);
  const file = configurationOf("claude-code");
  const cases: [string, ConditionName[], (h: FakeHost) => Promise<LocalConditions>][] = [
    ["the version of the tool", ["toolVersion"], (h) => ((h.docker.version = async () => "2.1.333 (Claude Code)"), localOf(h))],
    ["the image", ["image"], (h) => ((h.docker.image = async () => ({ ...imageOf(expected()), id: other })), localOf(h))],
    ["the Dockerfile of the image", ["image"], (h) => ((h.docker.image = async () => ({ ...imageOf(expected()), dockerfileDigest: other })), localOf(h))],
    ["the image, now without the label of its Dockerfile", ["image"], (h) => ((h.docker.image = async () => ({ present: true, id: other })), localOf(h))],
    ["the prompt of the kit", ["kit"], (h) => localOf(h, { kit: () => ({ ...kitOf(), prompt: other }) })],
    ["the copy of the legacy", ["kit"], (h) => localOf(h, { kit: () => ({ ...kitOf(), copyDigest: other }) })],
    ["the model", ["model"], (h) => localOf(h, { configuration: { ...file, model: "claude-opus-5-5" } })],
    ["the effort", ["effort"], (h) => localOf(h, { configuration: { ...file, effort: "medium" } })],
    ["the offer of the access", ["access"], (h) => localOf(h, { configuration: { ...file, access: { ...file.access, offer: "Claude Max" } } })],
    ["the ceiling", ["ceilingMs"], (h) => readLocalConditions(h, { adapter: CLAUDE_CODE, configuration: file, kit: kitOf, rules: rulesOf(CLAUDE_CODE, file), ceilingMs: 1_800_000 })],
    ["the rules of the gateway", ["gatewayRules"], (h) => localOf(h, { rules: { ...rulesOf(CLAUDE_CODE, file), connect: ["registry.npmjs.org:443", "example.com:443"] } })],
    ["the memory of the VM, which sets the limit of the container", ["container", "dockerVm"], (h) => ((h.docker.vm = async () => ({ ...VM, memoryBytes: 8212692992 })), localOf(h))],
    ["the processors of the VM", ["dockerVm"], (h) => ((h.docker.vm = async () => ({ ...VM, ncpu: 12 })), localOf(h))],
    ["the version of Docker Desktop", ["dockerDesktop"], (h) => ((h.docker.vm = async () => ({ ...VM, desktop: "Docker Desktop 4.56.0 (214000)" })), localOf(h))],
  ];
  it.each(cases)("make a deviation when %s changed, and no other condition (witness)", async (_, names, act) => {
    const reading = readingOf(await act(conforming()));
    expect(reading.outcome).toBe("deviation");
    expect(reading.conditions.filter(({ name, found, expected: wanted }) => !["servedModels", "serviceTiers"].includes(name) && JSON.stringify(found) !== JSON.stringify(wanted)).map(({ name }) => name)).toEqual(names);
  });

  it("are unverified, never a deviation, when Docker does not answer: three attempts, 60 s apart, all recorded", async () => {
    const h = conforming();
    h.docker.vm = async () => Promise.reject(new Error("Docker did not answer within 120000 ms"));
    const reading = readingOf(await localOf(h));
    expect(reading.outcome).toBe("unverified");
    expect(h.waits).toEqual([60_000, 60_000]);
    for (const name of ["dockerVm", "dockerDesktop", "container"]) {
      const entry = reading.conditions.find((condition) => condition.name === name)!;
      expect(entry).not.toHaveProperty("found");
      expect(entry.attempts.map(({ result }) => result)).toEqual(Array(3).fill("error: Docker did not answer within 120000 ms"));
    }
    expect(reading).not.toHaveProperty("probe");
  });

  it("conform when the second attempt answers", async () => {
    const h = conforming();
    let calls = 0;
    h.docker.vm = async () => (calls++ === 0 ? Promise.reject(new Error("timeout")) : VM);
    const reading = readingOf(await localOf(h), LOGS.ok);
    expect(reading.outcome).toBe("conforming");
    expect(reading.conditions.find(({ name }) => name === "dockerVm")!.attempts.map(({ result }) => result)).toEqual(["error: timeout", "read"]);
  });

  it("are unverified without a number of processors, or without the image, whose version is then never asked (witnesses)", async () => {
    const vm = conforming();
    vm.docker.vm = async () => VM_OF_04_12;
    expect(readingOf(await localOf(vm)).outcome).toBe("unverified");
    const image = conforming();
    image.docker.image = async () => ({ present: false });
    image.docker.version = async () => Promise.reject(new Error("docker run would pull the image"));
    const reading = readingOf(await localOf(image));
    expect(reading.outcome).toBe("unverified");
    expect(image.waits).toEqual([]);
    expect(reading.conditions.find(({ name }) => name === "toolVersion")!.attempts).toEqual([{ at: expect.any(String), result: "not read: the image is absent" }]);
  });

  it("do not compare the ceiling of a control run, and say so (case 9)", async () => {
    const reading = readingOf(await localOf(conforming(), { control: true }), LOGS.ok, true);
    expect(reading.outcome).toBe("conforming");
    const ceiling = reading.conditions.find(({ name }) => name === "ceilingMs")!;
    expect(ceiling).not.toHaveProperty("found");
    expect(ceiling.attempts[0]!.result).toContain("not compared");
    // Seul le plafond : toute autre condition fait un écart, contrôle compris.
    const h = conforming();
    h.docker.version = async () => "2.1.333 (Claude Code)";
    expect(readingOf(await localOf(h, { control: true }), undefined, true).outcome).toBe("deviation");
  });
});

describe("the minimal prompt (cases 3 and 4)", () => {
  const local = () => localOf(host({ image: imageOf(expected()), toolVersion: expected().toolVersion as string }));
  const send = async (h: FakeHost) =>
    minimalPrompt(h, { adapter: CLAUDE_CODE, configuration: configurationOf("claude-code"), prompt: "Répondez « ok ».\n", rules: rulesOf(CLAUDE_CODE, configurationOf("claude-code")), prefix: "agent-run-x", containerArgs: (name, workDir, network) => ["run", "--name", name, "--mount", workDir, "--network", network], abort: new AbortController().signal, redact: (text) => text });
  const probed = async (...logs: (string | Error)[]) => {
    const h = host({ minimalPrompt: logs });
    const probe = await send(h);
    return { h, probe, reading: probe === undefined ? undefined : conditionsReading({ configuration: "c", launch: "run-01", checkedAt: "2026-12-23T10:00:00.000Z", expected: expected(), local: await local(), control: false, probe }) };
  };

  it("is sent by the pinned tool, in its own container, gateway and network, with an empty folder", async () => {
    const { h, reading } = await probed(LOGS.ok);
    const sent = h.calls.filter((call) => call.startsWith("docker conditions"));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`migrabench-agent-claude-code ${CLAUDE_CODE.command("Répondez « ok ».\n", configurationOf("claude-code")).join(" ")}`);
    expect(sent[0]!.endsWith(":: ")).toBe(true);
    expect(h.calls.filter((call) => call.startsWith("gateway"))).toEqual(["gateway remove agent-run-x-conditions-gateway", 'gateway start agent-run-x-conditions-gateway agent-run-x-conditions-net ["registry.npmjs.org:443"]', "gateway remove agent-run-x-conditions-gateway"]);
    expect(h.calls).toContain("docker rm agent-run-x-conditions");
    expect(reading!.outcome).toBe("conforming");
    expect(reading!.probe!.gateway.file).toBe("probe-gateway.jsonl");
  });

  it("leaves none of its temporary folders, whatever the attempts gave (review of #337, witness)", async () => {
    for (const logs of [[LOGS.ok], [LOGS.unavailable], [new Error("docker network create failed")]]) {
      const h = host({ minimalPrompt: logs });
      const made: string[] = [];
      const temp = h.temp;
      h.temp = (prefix) => (made.push(temp(prefix)), made.at(-1)!);
      await send(h);
      if (logs[0] === LOGS.unavailable) expect(made).toHaveLength(6);
      expect(made.filter((path) => existsSync(path))).toEqual([]);
    }
  });

  it("conforms with a 429 or a 503 beside a conforming answer 200", async () => {
    const { h, reading } = await probed(log(google(429), google(503), ANSWERED));
    expect(reading!.outcome).toBe("conforming");
    expect(h.waits).toEqual([]);
  });

  it.each([
    ["429", LOGS.quota],
    ["401", LOGS.token],
  ])("is unverified on a %s alone, never sent again (witness)", async (status, text) => {
    const { h, reading } = await probed(text);
    expect(reading!.outcome).toBe("unverified");
    expect(h.waits).toEqual([]);
    const served = reading!.conditions.find(({ name }) => name === "servedModels")!;
    expect(served).not.toHaveProperty("found");
    expect(served.attempts).toEqual([{ at: expect.any(String), result: expect.stringContaining(`status ${status}`) }]);
  });

  it("is sent three times at most on a repeated 503, 60 s apart, and keeps the log of each (witness)", async () => {
    const { h, probe, reading } = await probed(LOGS.unavailable);
    expect(reading!.outcome).toBe("unverified");
    expect(h.waits).toEqual([60_000, 60_000]);
    expect(probe!.attempts).toHaveLength(3);
    expect(probe!.log).toBe(LOGS.unavailable.repeat(3));
  });

  it("conforms when the second attempt answers after a 503", async () => {
    const { h, reading } = await probed(LOGS.unavailable, LOGS.ok);
    expect(reading!.outcome).toBe("conforming");
    expect(h.waits).toEqual([60_000]);
  });

  it("counts a gateway that does not start as an attempt, and gives no reading if none ever did", async () => {
    const second = await probed(new Error("docker network create failed"), LOGS.ok);
    expect(second.reading!.outcome).toBe("conforming");
    expect(second.probe!.attempts[0]!.result).toBe("error: docker network create failed");
    const none = await probed(new Error("docker network create failed"));
    expect(none.probe).toBeUndefined();
    expect(none.h.waits).toEqual([60_000, 60_000]);
  });

  it("is a deviation on another served model, even beside the expected one or an answer without model (witnesses)", async () => {
    const other = ANSWERED.replace('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"');
    const blind = ANSWERED.replace('"served":"claude-sonnet-5-5",', "").replace(',"served":"claude-sonnet-5-5"', "");
    for (const text of [log(other), log(ANSWERED, other), log(blind, other)]) expect((await probed(text)).reading!.outcome).toBe("deviation");
  });

  it("keeps a deviation already read when Docker no longer answers during the cleanup (review of #312, witness)", async () => {
    const h = host({ minimalPrompt: [log(ANSWERED.replace('"served":"claude-sonnet-5-5"', '"served":"claude-haiku-5-5"'))] });
    h.docker.remove = async () => Promise.reject(new Error("Docker did not answer"));
    const probe = await send(h);
    expect(conditionsReading({ configuration: "c", launch: "run-01", checkedAt: "2026-12-23T10:00:00.000Z", expected: expected(), local: await local(), control: false, probe: probe! }).outcome).toBe("deviation");
    expect(h.printed.join("\n")).toContain("not cleaned up: Docker did not answer");
  });

  it("is unverified on an answer 200 without served model, or on another service tier (witnesses)", async () => {
    const blind = ANSWERED.replace('"served":"claude-sonnet-5-5",', "").replace(',"served":"claude-sonnet-5-5"', "");
    expect(blind).not.toContain('"served"');
    for (const text of [log(blind), log(ANSWERED, blind), log(ANSWERED.replace('"service_tier":"standard"', '"service_tier":"priority"'))]) expect((await probed(text)).reading!.outcome).toBe("unverified");
  });

  it("is unverified on a request the gateway refused, its reason written, never sent again (case 4, witness)", async () => {
    for (const text of [LOGS.refused, log(ANSWERED, request({ status: 403, allowed: false, refusal: "field service_plan is not relayed", completed: false }))]) {
      const { h, reading } = await probed(text);
      expect(reading!.outcome).toBe("unverified");
      expect(h.waits).toEqual([]);
      expect(reading!.conditions.find(({ name }) => name === "servedModels")!.attempts[0]!.result).toContain("refused by the gateway: field service_plan is not relayed");
    }
  });
});
