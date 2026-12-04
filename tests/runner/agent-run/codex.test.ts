// Adaptateur de Codex CLI (#236 ; revue de conception validée par Karim le
// 04/12, corrections comprises : les trois modes d'accès par la seule
// configuration, la passerelle et sa liste). La commande est celle de la sonde
// (tests/fixtures/probe236-0.174.0/PROVENANCE.md) ; les variables des accès
// distants viennent de la documentation de Codex (pages auth, non-interactive
// mode et enterprise/access-tokens, lues le 04/12) et ne sont pas éprouvées.
import { describe, expect, it } from "vitest";
import { ADAPTERS } from "../../../runner/agents/index.ts";
import { classify } from "../../../runner/agent-run/outcome.ts";
import { CODEX } from "../../../runner/agents/codex.ts";
import type { ConfigurationFile } from "../../../score/configuration.ts";
import { CODEX_JOURNAL, GATEWAY_LOG, gatewayWith, MODEL, ROLLOUT } from "../../score/codex-fixtures.ts";

const DIGEST = `sha256:${"a".repeat(64)}`;
const configuration = (mode: "local" | "subscription" | "api-key") =>
  ({
    tool: "codex-cli",
    model: mode === "local" ? MODEL : "a-remote-model",
    annexModels: [],
    effort: "high",
    access: { mode, offer: "x" },
    ...(mode === "local" ? { localModel: { digest: DIGEST, contextLength: 65536, minAvailableMemoryBytes: 1 } } : {}),
  }) as unknown as ConfigurationFile;

describe("the adapter of Codex CLI", () => {
  it("is known to agent-run", () => {
    expect([...ADAPTERS.keys()]).toEqual(["claude-code", "codex-cli", "antigravity-cli"]);
  });

  // Exigence entreprise (ADR 0012, E1 corrigé) : les trois modes, sans
  // changer le code.
  it.each([
    ["local", [], ["CODEX_API_KEY", "OPENAI_API_KEY", "CODEX_ACCESS_TOKEN"]],
    ["api-key", ["CODEX_API_KEY"], ["OPENAI_API_KEY", "CODEX_ACCESS_TOKEN"]],
    ["subscription", ["CODEX_ACCESS_TOKEN"], ["CODEX_API_KEY", "OPENAI_API_KEY"]],
  ] as const)("takes the %s access from the configuration alone", (mode, passed, refused) => {
    expect(CODEX.credentials(mode)).toEqual({ passed: [...passed], refused: [...refused] });
    const command = CODEX.command("migrate", configuration(mode));
    expect(command.slice(0, 2)).toEqual(["codex", "exec"]);
    expect(command).toContain('model_reasoning_effort="high"');
    expect(command.at(-1)).toBe("migrate");
    expect(command.includes("--oss")).toBe(mode === "local");
  });

  it("runs the local model as the probe did, with its declared context", () => {
    expect(CODEX.command("migrate", configuration("local"))).toEqual(["codex", "exec", "--json", "--dangerously-bypass-approvals-and-sandbox", "--skip-git-repo-check", "--oss", "--local-provider", "ollama", "--model", MODEL, "-c", 'model_reasoning_effort="high"', "-c", "model_context_window=65536", "migrate"]);
  });

  it("lets through the gateway the npm registry and the declared model only", () => {
    const local = CODEX.network!(configuration("local"), "http://host.docker.internal:11434");

    expect(local.rules).toEqual({ connect: ["registry.npmjs.org:443"], model: { upstream: "http://host.docker.internal:11434", name: MODEL, annex: [], effort: "high", routes: ["GET /v1/models", "GET /api/version", "GET /api/tags", "POST /v1/responses"] } });
    expect(local.env).toEqual({ CODEX_OSS_BASE_URL: "http://gateway:8080/v1", HTTP_PROXY: "http://gateway:8080", HTTPS_PROXY: "http://gateway:8080", NO_PROXY: "gateway" });
    // #256, B7 : en clé d'API, relais ; aucun tunnel vers l'API.
    expect(CODEX.network!(configuration("api-key"), "x").rules).toEqual({ connect: ["registry.npmjs.org:443"], relay: { api: "openai", upstream: "https://api.openai.com", name: "a-remote-model", annex: [], effort: "high", credential: { variable: "CODEX_API_KEY", header: "authorization" } } });
    expect(CODEX.network!(configuration("api-key"), "x").env).toMatchObject({ CODEX_API_KEY: "sk-placeholder" });
    expect(CODEX.command("migrate", configuration("api-key"))).toContain('openai_base_url="http://gateway:8080/v1"');
    expect(CODEX.network!(configuration("subscription"), "x").rules).toEqual({ connect: ["registry.npmjs.org:443", "chatgpt.com:443", "auth.openai.com:443"] });
  });

  it("reads a session in its journal and, locally, the answers the gateway saw", () => {
    expect(CODEX.readSession(CODEX_JOURNAL, { access: "local", gateway: GATEWAY_LOG })).toEqual({ started: true, access: "local", modelAnswered: true });
    expect(CODEX.readSession("Error: OSS setup failed\n", { access: "local" })).toEqual({ started: false, modelAnswered: false });
    expect(CODEX.readSession(CODEX_JOURNAL, { access: "local", gateway: gatewayWith(() => undefined) })).toMatchObject({ started: true, modelAnswered: false });
    expect(CODEX.readSession(CODEX_JOURNAL, { access: "subscription", rollout: ROLLOUT })).toEqual({ started: true, access: "subscription", modelAnswered: true });
  });
});

// Relecture ciblée de #236 : sur un accès distant, l'agent qui supprime son
// fichier de session après une réponse ne doit pas y gagner une relance.
describe("a run of Codex on its subscription without its session file", () => {
  const facts = { journal: CODEX_JOURNAL, exitCode: 0, stoppedAtCeiling: false, slept: false };

  it("counts in N once the model answered: the score will find it not evaluable", () => {
    expect(classify(CODEX, configuration("subscription"), facts)).toEqual({ kind: "run" });
  });

  it("is a bench failure before any answer", () => {
    const silent = CODEX_JOURNAL.split("\n").slice(0, 3).join("\n");
    expect(classify(CODEX, configuration("subscription"), { ...facts, journal: silent })).toMatchObject({ kind: "bench", reason: "access-mismatch" });
  });
});

describe("a run of Codex in API key mode, behind the relay (#256, B7)", () => {
  const facts = { journal: CODEX_JOURNAL, exitCode: 0, stoppedAtCeiling: false, slept: false, rollout: ROLLOUT };
  const declared = { ...configuration("api-key"), model: MODEL };

  it("is read at the gateway, without its session file", () => {
    expect(classify(CODEX, declared, { ...facts, gateway: GATEWAY_LOG })).toEqual({ kind: "run" });
    expect(classify(CODEX, declared, { ...facts, gateway: gatewayWith(() => undefined) })).toMatchObject({ kind: "bench", reason: "model-server-unavailable" });
  });
});
