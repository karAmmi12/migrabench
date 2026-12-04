// Configuration d'un outil local (#236 ; revue de conception validée par Karim
// le 04/12, corrections comprises : B4, C2, C3, D4) : le modèle servi
// déclaré, le journal de la passerelle, les pannes du serveur de modèle et la
// durée mesurée par le banc. Vraies sorties de Codex derrière la passerelle
// (codex-fixtures.ts) ; les relevés sont ceux d'agent-records.ts, complétés.
import { describe, expect, it } from "vitest";
import { cited, sha256 } from "../../shared/digest.ts";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { BEFORE_AGENT_BENCH_FAILURES, BUDGET_BENCH_FAILURES, checkConfiguration, type ConfigurationFile, type ConfigurationTree, measuredPath, STOP_CAUSES } from "../../score/configuration.ts";
import { toolProfile } from "../../score/tool-profile.ts";
import { agentRunText, configurationFile, interruptionFolder, interruptionPath, type StoppedRunSpec } from "./agent-records.ts";
import { CODEX_JOURNAL, GATEWAY_LOG, gatewayWith, MODEL } from "./codex-fixtures.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures } from "./score-variants.ts";

const campaign = campaign25755f0();
const ID = "codex-cli-without-framing";
const DIRECTORY = `candidates/${ID}`;
const run = (n: number) => `${DIRECTORY}/run-${n}`;
const measured = (n: number): VersionedMeasure => {
  const input = asRun(campaign.references[n % 5] as Input, measuredPath(run(n)), `20261204T00000${n}Z-25755f0-candidates-${ID}-run-${n}`, MIGRATED);
  return { path: `results/counted/${input.measure.measureId}`, input };
};
const DIGEST = `sha256:${"a".repeat(64)}`;
const LOCAL = { digest: DIGEST, contextLength: 65536, minAvailableMemoryBytes: 1 };
const SERVER = { version: "0.16.2", digest: DIGEST, contextLength: 65536 };

const declared = (overrides: Partial<ConfigurationFile> = {}, runs = [run(1), run(2)], interruptions: string[] = []) =>
  configurationFile(ID, DIRECTORY, CAMPAIGN_25755F0, { runs, interruptions }, { tool: "codex-cli", model: MODEL, access: { mode: "local", offer: "local" }, localModel: LOCAL, ...overrides });

const ref = (file: string, text: string) => ({ file, digest: cited(sha256(text)) });
function provenance(n: number, { gateway = GATEWAY_LOG, record = {} }: { gateway?: string; record?: Record<string, unknown> } = {}) {
  const base = JSON.parse(agentRunText(ID, run(n))) as Record<string, unknown>;
  return { journal: CODEX_JOURNAL, gateway, agentRun: JSON.stringify({ ...base, startedAt: "2026-12-10T07:00:00Z", endedAt: "2026-12-10T07:20:00Z", gateway: ref("gateway.jsonl", gateway), modelServer: SERVER, ...record }) };
}
const tree = (changed: Record<string, ReturnType<typeof provenance>> = {}, interruptions: ConfigurationTree["interruptions"] = []): ConfigurationTree => ({
  candidateDirs: [run(1), run(2)],
  provenance: (candidate) => changed[candidate] ?? provenance(candidate === run(1) ? 1 : 2),
  interruptions,
});
const check = (file = declared(), given = tree()) => checkConfiguration(file, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), measured(1), measured(2)], given);

describe("the declaration of a local configuration (B4)", () => {
  it("is read with the digest and the context of its served model", () => {
    expect(check().runs).toHaveLength(2);
  });

  it.each([
    ["no served model", { localModel: undefined }, "declares no local model"],
    ["a digest that is not a sha256", { localModel: { ...LOCAL, digest: "abc" } }, "declares no local model"],
    ["no minimum of available memory", { localModel: { digest: DIGEST, contextLength: 65536 } }, "declares no local model"],
    ["a served model for a remote access", { access: { mode: "api-key", offer: "x" } }, "only a local access declares"],
  ])("is refused with %s", (_, overrides, message) => {
    expect(() => check(declared(overrides as Partial<ConfigurationFile>))).toThrow(message);
  });

  it.each([
    ["another model served", { modelServer: { ...SERVER, digest: `sha256:${"b".repeat(64)}` } }, "model server"],
    ["another context", { modelServer: { ...SERVER, contextLength: 4096 } }, "model server"],
    ["no model server", { modelServer: undefined }, "model server"],
    ["another version of the server", { modelServer: { ...SERVER, version: "0.17.0" } }, "version of the model server"],
    ["no log of the gateway cited", { gateway: undefined }, "log of the bench gateway"],
    ["a log with another digest", { gateway: { file: "gateway.jsonl", digest: "sha256:0000" } }, "digest"],
  ])("refuses a run with %s", (_, record, message) => {
    expect(() => check(declared(), tree({ [run(2)]: provenance(2, { record }) }))).toThrow(message);
  });

  it("refuses a log of the gateway that served another model: a fault of the bench, never a substitution (B2)", () => {
    const gateway = gatewayWith((request) => [request, { ...request, model: "llama3" }]);

    expect(() => check(declared(), tree({ [run(2)]: provenance(2, { gateway }) }))).toThrow("fault of the bench");
  });
});

describe("a failure of the model server (C2 to C4)", () => {
  const folder = (spec: Partial<StoppedRunSpec> & { gateway: string; reason: string; modelServer?: unknown }) => {
    const made = interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T07:10:00Z", cause: "bench", bench: { reason: spec.reason, diagnostic: "no answer of the model server" } });
    const record = JSON.parse(made.files["interruption.json"] as string) as Record<string, any>;
    Object.assign(record, { gateway: ref("gateway.jsonl", spec.gateway) });
    const files: Record<string, string> = { ...made.files, "gateway.jsonl": spec.gateway };
    if (spec.modelServer !== undefined) {
      record["bench"].modelServer = spec.modelServer;
      files["ollama.log"] = "llama runner process has terminated";
    }
    files["interruption.json"] = JSON.stringify(record);
    return { path: made.path, files };
  };
  const EVIDENCE = { log: ref("ollama.log", "llama runner process has terminated"), memory: { availableBytes: 12345 } };
  const withStop = (stop: ConfigurationTree["interruptions"][number]) => check(declared({}, [run(1), run(2)], [interruptionPath(ID, "run-3")]), tree({}, [stop]));
  const none = gatewayWith(() => undefined);

  it("is listed with its budget: unavailable before any answer outside it, lost and gateway lost inside", () => {
    expect(BEFORE_AGENT_BENCH_FAILURES).toContain("model-server-unavailable");
    expect(BUDGET_BENCH_FAILURES).toEqual(expect.arrayContaining(["model-server-lost", "gateway-lost"]));
    expect(STOP_CAUSES).toContain("model-server");
  });

  it("before any answer is relaunched outside the budget, when the gateway saw none", () => {
    const configuration = withStop(folder({ reason: "model-server-unavailable", gateway: none }));

    expect(configuration.agent).toMatchObject({ relaunched: [], counted: [], benchFailures: [{ reason: "model-server-unavailable" }] });
    expect(() => withStop(folder({ reason: "model-server-unavailable", gateway: GATEWAY_LOG }))).toThrow("shows an answer of the model");
  });

  it("after an answer takes the one relaunch of the budget, with the log of the server and the memory", () => {
    const configuration = withStop(folder({ reason: "model-server-lost", gateway: GATEWAY_LOG, modelServer: EVIDENCE }));

    expect(configuration.agent?.relaunched).toMatchObject([{ reason: "model-server-lost" }]);
  });

  it("cannot be claimed without the log of the gateway, nor after no answer for a lost one, nor on a remote access", () => {
    const bare = interruptionFolder(ID, { name: "run-3", stoppedAt: "2026-12-10T07:10:00Z", cause: "bench", bench: { reason: "model-server-unavailable", diagnostic: "silent" } });
    expect(() => withStop(bare)).toThrow("cites no log of the bench gateway");
    expect(() => withStop(folder({ reason: "model-server-lost", gateway: none, modelServer: EVIDENCE }))).toThrow("shows no answer of the model");
    const remote = declared({ access: { mode: "subscription", offer: "x" }, localModel: undefined } as unknown as Partial<ConfigurationFile>, [], [interruptionPath(ID, "run-3")]);
    expect(() => checkConfiguration(remote, { path: CAMPAIGN_25755F0, campaign }, versionedMeasures(), { candidateDirs: [], provenance: () => ({}), interruptions: [bare] })).toThrow("only a local access");
  });

  it.each([
    ["no evidence", undefined],
    ["no memory reading", { log: EVIDENCE.log }],
    ["an empty log", { ...EVIDENCE, log: ref("ollama.log", "") }],
  ])("is not a lost server with %s", (_, modelServer) => {
    expect(() => withStop(folder({ reason: "model-server-lost", gateway: GATEWAY_LOG, modelServer }))).toThrow(/log of the model server and a reading of the memory|digest/);
  });
});

describe("the duration of a run (D4)", () => {
  it("is the one the bench measures, and the one of the model calls is the gateway's", () => {
    const profile = toolProfile(check());
    const line = (key: string) => profile.cost.lines.find((entry) => entry.key === key);

    expect(line("durationMs")).toMatchObject({ measured: 2, median: 1_200_000 });
    expect(line("durationApiMs")).toMatchObject({ measured: 2, median: 3 });
    expect(line("declaredDurationMs")).toBeUndefined();
  });
});
