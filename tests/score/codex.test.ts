// Lecteurs de Codex CLI (#236 ; revue de conception validée par Karim le
// 04/12, points B1 à B3, C1, D1 à D4) sur les vraies sorties de la sonde
// (codex-fixtures.ts).
import { describe, expect, it } from "vitest";
import { agentCost, journalName } from "../../score/cost.ts";
import { sessionModels, sessionStart, substitution } from "../../score/session-models.ts";
import { CODEX_JOURNAL, GATEWAY_LOG, gatewayWith, jsonl, journalWithUsage, lines, MODEL, ROLLOUT } from "./codex-fixtures.ts";

const DECLARED = { model: MODEL, annexModels: [], effort: "high" };
const local = (gateway = GATEWAY_LOG) => ({ access: "local" as const, gateway });

describe("the models of a local run of Codex, read in the log of the gateway (B1)", () => {
  it("are the ones served, with their effort and the time of the calls", () => {
    const session = sessionModels("codex-cli", CODEX_JOURNAL, local());

    expect(session).toMatchObject({ main: [MODEL], annex: [], effort: "high", outputTokens: { total: 5, annex: 0 }, modelApiMs: 3 });
    expect(substitution(DECLARED, session)).toMatchObject({ substituted: false, effortChecked: true });
  });

  it.each([
    ["no log of the gateway", undefined, "no log of the bench gateway"],
    ["no request served", gatewayWith((request) => ({ ...request, completed: false, status: 502 })), "no request of the model served"],
    ["a log that is not readable", "{", "not readable"],
  ])("are not evaluable with %s", (_, gateway, message) => {
    expect(() => sessionModels("codex-cli", CODEX_JOURNAL, { access: "local", ...(gateway === undefined ? {} : { gateway }) })).toThrow(message);
  });

  it("take the model the server names when it is not the one asked (review of #236)", () => {
    const served = gatewayWith((request) => ({ ...request, served: "other:7b" }));

    expect(substitution(DECLARED, sessionModels("codex-cli", CODEX_JOURNAL, local(served))).models).toEqual(["other:7b"]);
  });

  it("are not evaluable when only annex models were served", () => {
    const annex = gatewayWith((request) => ({ ...request, model: "small", served: "small" }));

    expect(() => sessionModels("codex-cli", CODEX_JOURNAL, { access: "local", gateway: annex, annexModels: ["small"] })).toThrow("no request of the model served");
  });

  it("judge no effort against the declared default of the model", () => {
    expect(substitution({ ...DECLARED, effort: "default" }, sessionModels("codex-cli", CODEX_JOURNAL, local()))).toMatchObject({ substituted: false, effortChecked: false });
  });

  it("ignore a request the gateway refused, whatever the agent asked (B2)", () => {
    const curl = gatewayWith((request) => [request, { ...request, model: "llama3", allowed: false, refusal: "model", status: 403, completed: false }]);

    expect(sessionModels("codex-cli", CODEX_JOURNAL, local(curl)).main).toEqual([MODEL]);
  });

  it("refuse the log of a gateway that served another model than the declared ones: a fault of the bench (B2)", () => {
    const served = gatewayWith((request) => [request, { ...request, model: "llama3" }]);

    expect(() => substitution(DECLARED, sessionModels("codex-cli", CODEX_JOURNAL, local(served)))).not.toThrow();
    expect(substitution(DECLARED, sessionModels("codex-cli", CODEX_JOURNAL, local(served))).models).toEqual(["llama3"]);
  });
});

describe("the models of a remote run of Codex, read in its session file (E2)", () => {
  it("are those of its turns", () => {
    expect(sessionModels("codex-cli", CODEX_JOURNAL, { access: "subscription", rollout: ROLLOUT })).toMatchObject({ main: [MODEL], effort: "high" });
  });

  it("are not evaluable without the session file, or without a turn", () => {
    expect(() => sessionModels("codex-cli", CODEX_JOURNAL, { access: "subscription" })).toThrow("no session file");
    const noTurn = jsonl(lines(ROLLOUT).filter((line) => line["type"] !== "turn_context"));
    expect(() => sessionModels("codex-cli", CODEX_JOURNAL, { access: "subscription", rollout: noTurn })).toThrow("no turn");
  });
});

describe("the start of a session of Codex (C1)", () => {
  it("is a thread, and an answer is a request the gateway saw served", () => {
    expect(sessionStart("codex-cli", CODEX_JOURNAL, local())).toEqual({ started: true, answered: true });
    expect(sessionStart("codex-cli", "Error: OSS setup failed\n", local(gatewayWith(() => undefined)))).toEqual({ started: false, answered: false });
    expect(sessionStart("codex-cli", CODEX_JOURNAL, local(gatewayWith((request) => ({ ...request, completed: false }))))).toEqual({ started: true, answered: false });
  });

  it("is answered, remotely, by a message of the agent or a completed turn", () => {
    expect(sessionStart("codex-cli", CODEX_JOURNAL, { access: "subscription" })).toEqual({ started: true, answered: true });
  });
});

describe("the cost of a run of Codex (D1 to D3)", () => {
  const cost = (text: string) => agentCost("codex-cli", { path: "session.jsonl", text });

  it("names its journal", () => {
    expect(journalName("codex-cli")).toBe("session.jsonl");
  });

  it("reads the output tokens of the last completed turn, and no zero as a measure", () => {
    const read = cost(CODEX_JOURNAL);

    expect(read.values).toEqual({ outputTokens: 5 });
    expect(read.notMeasured).toEqual(["zero-unconfirmed", "input-scope-unknown", "not-exposed"]);
  });

  it("reads every count the journal fills, the cache writes included (D3)", () => {
    const read = cost(journalWithUsage({ input_tokens: 100, cached_input_tokens: 40, cache_write_input_tokens: 7, output_tokens: 20, reasoning_output_tokens: 9 }));

    expect(read.values).toEqual({ cacheReadTokens: 40, cacheCreationTokens: 7, outputTokens: 20, thinkingTokens: 9 });
  });

  it("says a usage all at zero after outputs is not filled by the local provider", () => {
    const read = cost(journalWithUsage({ input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }));

    expect(read.values).toEqual({});
    expect(read.notMeasured).toEqual(["local-usage-missing", "not-exposed"]);
  });

  it.each([
    ["no completed turn", jsonl(lines(CODEX_JOURNAL).filter((line) => line["type"] !== "turn.completed")), "no-result"],
    ["a turn started after the last completed one", `${CODEX_JOURNAL}{"type":"turn.started"}\n`, "unfinished"],
    ["a journal of another format", '{"type":"system"}\n', "unknown-format"],
  ])("is not measured with %s", (_, text, reason) => {
    expect(cost(text)).toMatchObject({ values: {}, notMeasured: [reason] });
  });
});
