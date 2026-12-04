// Serveur de modèle local d'agent-run (#236 ; revue de conception validée par
// Karim le 04/12 : B4, B5, C2, C3, C5, et la mémoire minimale). Fonctions
// pures ; les réponses d'Ollama suivent sa documentation (pages api/tags et
// api/ps, lues le 04/12), à confirmer sur le run de contrôle ; le journal de
// la passerelle est celui de la sonde (tests/fixtures/probe236-0.174.0/), et
// `vm_stat` celui relevé sur le Mac de Karim le 04/12.
import { describe, expect, it } from "vitest";
import { availableMemoryOf, modelServerProblems, type ModelServerFacts, serverFailure } from "../../../runner/agent-run/model-server.ts";
import { GATEWAY_LOG, gatewayWith } from "../../score/codex-fixtures.ts";

const DIGEST = "a".repeat(64);
const LOCAL = { digest: `sha256:${DIGEST}`, contextLength: 65536, minAvailableMemoryBytes: 1000 };
const facts = (change: Partial<ModelServerFacts> = {}): ModelServerFacts => ({
  version: "0.16.2",
  models: [{ name: "gpt-oss:20b", digest: DIGEST }],
  loaded: [{ name: "gpt-oss:20b", digest: DIGEST, context_length: 65536 }],
  log: 'level=INFO msg="Ollama cloud disabled: true"\n',
  availableMemoryBytes: 2000,
  ...change,
});

describe("the prerequisites of a local model", () => {
  it("are met by the declared model, alone and loaded with its context, cloud off, memory free", () => {
    expect(modelServerProblems("gpt-oss:20b", LOCAL, facts())).toEqual([]);
  });

  it.each([
    ["the model absent, never pulled", { models: [] }, "is not on the model server"],
    ["another digest", { models: [{ name: "gpt-oss:20b", digest: "b".repeat(64) }] }, `sha256:${"b".repeat(64)}`],
    ["the model not loaded", { loaded: [] }, "is not loaded"],
    ["another model loaded", { loaded: [...facts().loaded, { name: "llama3:latest", digest: "c", context_length: 4096 }] }, "llama3:latest"],
    ["another context", { loaded: [{ name: "gpt-oss:20b", digest: DIGEST, context_length: 4096 }] }, "context 4096"],
    ["the cloud not shown off", { log: "listening\n" }, "OLLAMA_NO_CLOUD=1"],
    ["the cloud turned on again after an older start", { log: 'Ollama cloud disabled: true\nOllama cloud disabled: false\n' }, "OLLAMA_NO_CLOUD=1"],
    ["no log of the server", { log: undefined }, "MIGRABENCH_OLLAMA_LOG"],
    ["too little memory", { availableMemoryBytes: 999 }, "999"],
  ])("refuse %s", (_, change, message) => {
    expect(modelServerProblems("gpt-oss:20b", LOCAL, facts(change as Partial<ModelServerFacts>)).join("\n")).toContain(message);
  });
});

describe("a model server that fails during the run (C2, C3)", () => {
  const failed = (request: Record<string, unknown>) => ({ ...request, completed: false, status: 502, upstreamError: "connect ECONNREFUSED" });

  it("is unavailable when it fails before serving any request", () => {
    expect(serverFailure(gatewayWith(failed), 1)).toBe("unavailable");
  });

  it("is lost when its last request fails after an answer, and the agent fails", () => {
    expect(serverFailure(gatewayWith((request) => [request, failed(request)]), 1)).toBe("lost");
    expect(serverFailure(gatewayWith((request) => [request, { ...request, completed: false, status: 500 }]), 1)).toBe("lost");
  });

  it.each([
    ["the real log of a served run", GATEWAY_LOG, 0],
    ["a failure the agent recovered from", gatewayWith((request) => [failed(request), request]), 1],
    ["a failed request after which the agent ended well", gatewayWith((request) => [request, failed(request)]), 0],
    ["a request the server rejects as the agent made it", gatewayWith((request) => [request, { ...request, completed: false, status: 400 }]), 1],
  ])("is none for %s", (_, log, exitCode) => {
    expect(serverFailure(log, exitCode)).toBeUndefined();
  });
});

describe("the available memory of the Mac", () => {
  const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                     5220.
Pages active:                                 289714.
Pages inactive:                               284621.
Pages speculative:                              5072.
Pages throttled:                                   0.
Pages wired down:                             248172.
Pages purgeable:                                   4.
`;

  it("is the free, inactive, speculative and purgeable pages of vm_stat", () => {
    expect(availableMemoryOf(VM_STAT)).toBe((5220 + 284621 + 5072 + 4) * 16384);
  });

  it("is not read from another output", () => {
    expect(() => availableMemoryOf("nothing")).toThrow("vm_stat");
  });
});
