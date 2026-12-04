// `agent-run` pour un agent derrière la passerelle du banc (#236 ; revue de
// conception validée par Karim le 04/12, corrections comprises), sur l'hôte
// factice. Le journal de Codex et celui de la passerelle sont ceux de la sonde
// (tests/fixtures/probe236-0.174.0/) ; le score relit ce qu'agent-run écrit.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentRun } from "../../../runner/agent-run/run.ts";
import { checkConfiguration, type ConfigurationFile, measuredPath } from "../../../score/configuration.ts";
import { CODEX_JOURNAL, GATEWAY_LOG, gatewayWith, MODEL, ROLLOUT } from "../../score/codex-fixtures.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "../../score/score-variants.ts";
import { configuration, DEV_KIT, fakeHost, type FakeHost, type FakeOptions, readJson } from "./fake-host.ts";

const ID = "codex-cli-without-framing";
const DIRECTORY = `candidates/${ID}`;
const DIGEST = "a".repeat(64);
const file = (): ConfigurationFile =>
  configuration({ id: ID, directory: DIRECTORY, tool: "codex-cli", model: MODEL, access: { mode: "local", offer: "local" }, localModel: { digest: `sha256:${DIGEST}`, contextLength: 65536, minAvailableMemoryBytes: 1000 }, kit: DEV_KIT });
const SERVER = { models: [{ name: MODEL, digest: DIGEST }], loaded: [{ name: MODEL, digest: DIGEST, context_length: 65536 }] };

let host: FakeHost;
afterEach(() => host.dispose());

function start(options: FakeOptions = {}) {
  host = fakeHost({ env: {}, gatewayLog: GATEWAY_LOG, rollout: ROLLOUT, modelServer: SERVER, agent: { journal: CODEX_JOURNAL }, ...options });
  const path = `results/configurations/${ID}.json`;
  writeFileSync(join(host.root, path), JSON.stringify(file()));
  return agentRun(host, { mode: "counted", configuration: ID, run: "run-01" });
}
const text = (path: string) => readFileSync(join(host.root, path), "utf8");
const RUN = `${DIRECTORY}/run-01`;
const RECORD = `results/interruptions/${ID}/run-01`;

describe("a local run of Codex", () => {
  it("goes behind a gateway, probed then restarted, and versions what the bench saw", async () => {
    const result = await start();

    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" }, runDir: RUN });
    const gateway = host.calls.filter((call) => call.startsWith("gateway "));
    expect(gateway.map((call) => call.split(" ").slice(0, 2).join(" "))).toEqual(["gateway remove", "gateway start", "gateway remove", "gateway start", "gateway remove"]);
    expect(gateway[1]).toContain('["registry.npmjs.org:443"]');
    const agent = host.calls.find((call) => call.startsWith("docker run "))!;
    expect(agent).toContain("--network agent-run-codex-cli-without-framing-run-01-net");
    expect(agent).toContain("CODEX_OSS_BASE_URL=http://gateway:8080/v1");
    expect(text(`${RUN}/provenance/gateway.jsonl`)).toBe(GATEWAY_LOG);
    expect(readJson<object>(host, `${RUN}/provenance/agent-run.json`)).toMatchObject({ modelServer: { version: "0.16.2", digest: `sha256:${DIGEST}`, contextLength: 65536 }, gateway: { file: "gateway.jsonl" }, rollout: { file: "rollout.jsonl" } });
  });

  it("is read by the score as agent-run wrote it", async () => {
    await start();
    const campaign = campaign25755f0();
    const measure = asRun(campaign.references[0] as Input, measuredPath(RUN), "20261210T000000Z-25755f0-candidates-codex-run-01", MIGRATED);
    const provenance = { agentRun: text(`${RUN}/provenance/agent-run.json`), journal: text(`${RUN}/provenance/session.jsonl`), gateway: text(`${RUN}/provenance/gateway.jsonl`), rollout: text(`${RUN}/provenance/rollout.jsonl`) };
    const checked = checkConfiguration({ ...file(), campaign: CAMPAIGN_25755F0, runs: [RUN] }, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), { path: `results/counted/${measure.measure.measureId}`, input: measure }], { candidateDirs: [RUN], provenance: () => provenance, interruptions: [] });

    expect(checked.runs[0]?.agent).toMatchObject({ effortChecked: true, modelApiMs: 3 });
  });

  it.each([
    ["the declared model is not on the server", { modelServer: { models: [], loaded: [] } }, "is not on the model server"],
    ["the available memory is too small", { modelServer: { ...SERVER, availableMemoryBytes: 999 } }, "Available memory is 999 bytes"],
  ])("is refused before the stack when %s, without any record", async (_, options, message) => {
    const result = await start(options);

    expect(result).toMatchObject({ status: "refused", problems: expect.arrayContaining([expect.stringContaining(message)]) });
    expect(host.calls.filter((call) => /^(stack|lock|gateway|git)/.test(call))).toEqual([]);
    expect(existsSync(join(host.root, RECORD))).toBe(false);
  });
});

describe("a model server or a gateway that fails", () => {
  const failed = (request: Record<string, unknown>) => ({ ...request, completed: false, status: 502, upstreamError: "connect ECONNREFUSED" });
  const lost = { gatewayLog: gatewayWith((request) => [request, failed(request)]), agent: { journal: CODEX_JOURNAL, exit: { exitCode: 1 } } };

  it("before any answer is a bench failure model-server-unavailable", async () => {
    const result = await start({ gatewayLog: gatewayWith(failed), agent: { journal: CODEX_JOURNAL, exit: { exitCode: 1 } } });

    expect(result).toMatchObject({ outcome: { kind: "bench", reason: "model-server-unavailable" }, recordDir: RECORD });
  });

  it("after an answer is a bench failure model-server-lost, with the log of the server and the memory", async () => {
    const result = await start({ ...lost, serverLog: "llama runner process has terminated\n" });

    expect(result).toMatchObject({ outcome: { kind: "bench", reason: "model-server-lost" } });
    expect(readJson<object>(host, `${RECORD}/interruption.json`)).toMatchObject({ bench: { reason: "model-server-lost", modelServer: { log: { file: "ollama.log" }, memory: { availableBytes: 4321 } } } });
    expect(text(`${RECORD}/ollama.log`)).toContain("llama runner");
  });

  it("is not lost when the server still generates after the agent: the run counts (review of #236)", async () => {
    const result = await start({ ...lost, serverLog: "x\n", serverGenerates: true });

    expect(result).toMatchObject({ outcome: { kind: "run" } });
  });

  it("after an answer, without a log to version, counts as a run stopped by the model server", async () => {
    const result = await start(lost);

    expect(result).toMatchObject({ outcome: { kind: "run", stoppedBy: "model-server" } });
  });

  it("a session file that cannot be copied never loses the end of the run", async () => {
    const result = await start({ sessionFilesFail: true });

    expect(result).toMatchObject({ status: "done", outcome: { kind: "run" } });
  });

  it("refuses a model server that is not on this machine", async () => {
    const result = await start({ env: { MIGRABENCH_OLLAMA_URL: "http://10.0.0.5:11434" } });

    expect(result).toMatchObject({ status: "refused", problems: [expect.stringContaining("is not on this machine")] });
  });

  it("a gateway that cannot be read is a bench failure gateway-lost, and the gateway is removed", async () => {
    const result = await start({ gatewayLog: undefined as unknown as string });

    expect(result).toMatchObject({ outcome: { kind: "bench", reason: "gateway-lost" } });
    expect(host.calls.filter((call) => call.startsWith("gateway ")).at(-1)).toContain("gateway remove");
  });
});
