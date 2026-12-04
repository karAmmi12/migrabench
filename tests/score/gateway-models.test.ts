// Ce que le journal de la passerelle dit d'un run au relais (#256 ; revue de
// conception validée par Karim le 04/12 : B2 à B5, C3).
//
// Journal : COPIE DU VRAI JOURNAL de la sonde d'un tour, lancée par Karim le
// 04/12 avec le vrai jeton (fixtures/agent-probes/claude-code-relay/
// 20261204T212504Z/gateway.jsonl, commit 0cc2fd8). Chaque variante en dérive
// et dit ce qu'elle change.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gatewaySession, relayStart, witness } from "../../score/gateway-models.ts";
import { ROOT } from "../../shared/root.ts";

const REAL = readFileSync(join(ROOT, "fixtures/agent-probes/claude-code-relay/20261204T212504Z/gateway.jsonl"), "utf8");
const DECLARED = { model: "claude-sonnet-5-5", annexModels: [] as string[] };

type Entry = Record<string, unknown>;
const lines = (): Entry[] => REAL.trim().split("\n").map((line) => JSON.parse(line) as Entry);
const text = (entries: Entry[]) => entries.map((entry) => JSON.stringify(entry)).join("\n");
// Le vrai journal, suivi de variantes de sa première requête.
const plus = (...changes: Entry[]) => text([...lines(), ...changes.map((change) => ({ ...lines().find((entry) => entry["kind"] === "request"), ...change }))]);
const without = (entries: Entry[], ...changes: Entry[]) => text([...entries.filter((entry) => entry["kind"] !== "request"), ...changes.map((change) => ({ ...lines().find((entry) => entry["kind"] === "request"), ...change }))]);
const NOT_SERVED = { status: 401, completed: false, served: undefined, usage: undefined };

describe("the models of a run behind the relay, read from the log of the gateway", () => {
  it("gives the declared model, its effort, its tokens and the time of its calls, on the real log", () => {
    expect(gatewaySession(REAL, DECLARED)).toEqual({ main: ["claude-sonnet-5-5"], annex: [], effort: "high", outputTokens: { total: 80, annex: 0 }, modelApiMs: 2575, calls: { served: 2, effortUnseen: 0, refused: [] } });
  });

  it("is a substitution when the provider says another model answered (B3)", () => {
    expect(gatewaySession(plus({ served: "claude-haiku-5-5" }), DECLARED).main).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("accepts a served name the configuration declares, and reports the model under its declared name (B1, B3)", () => {
    const session = gatewaySession(plus({ served: "claude-sonnet-5-5-0001" }), { model: "sonnet-slug", apiModel: "claude-sonnet-5-5", annexModels: [], servedModels: ["claude-sonnet-5-5-0001"] });

    expect(session.main).toEqual(["sonnet-slug"]);
  });

  it("counts a refused request and never makes it a substitution (B2, C2)", () => {
    const refused = { allowed: false, status: 403, completed: false, served: undefined, usage: undefined, model: "claude-opus-5-5", refusal: "model claude-opus-5-5 is neither claude-sonnet-5-5 nor a declared annex model" };
    const session = gatewaySession(plus(refused, refused), DECLARED);

    expect(session.main).toEqual(["claude-sonnet-5-5"]);
    expect(session.calls.refused).toEqual([{ model: "claude-opus-5-5", refusal: refused.refusal, count: 2 }]);
  });

  it("keeps annex models apart, with their share of the output tokens", () => {
    const session = gatewaySession(plus({ model: "claude-haiku-5-5", served: "claude-haiku-5-5", effort: undefined, usage: { output_tokens: 20 } }), { ...DECLARED, annexModels: ["claude-haiku-5-5"] });

    expect(session).toMatchObject({ main: ["claude-sonnet-5-5"], annex: ["claude-haiku-5-5"], outputTokens: { total: 100, annex: 20 } });
  });

  it("counts the requests of the declared model that show no effort, and gives none when no request shows it (C3)", () => {
    expect(gatewaySession(plus({ effort: undefined }), DECLARED)).toMatchObject({ effort: "high", calls: { effortUnseen: 1 } });
    expect(gatewaySession(without(lines(), { effort: undefined }), DECLARED)).not.toHaveProperty("effort");
  });

  it("reads the tokens of Gemini, thoughts included", () => {
    expect(gatewaySession(without(lines(), { path: "/v1beta/models/claude-sonnet-5-5:generateContent", usage: { candidatesTokenCount: 5, thoughtsTokenCount: 7 } }), DECLARED).outputTokens).toEqual({ total: 12, annex: 0 });
  });

  it.each([
    ["no request at all", without(lines())],
    ["only refused ones", without(lines(), { allowed: false, status: 403, completed: false })],
    ["only a token count", without(lines(), { path: "/v1/messages/count_tokens?beta=true" })],
    ["an unreadable log", "{"],
  ])("cannot be checked with %s (B4)", (_, log) => {
    expect(() => gatewaySession(log, DECLARED)).toThrow();
  });
});

describe("the start of a session behind the relay (B5, B6)", () => {
  it("has answered when a request of the model was served, on the real log", () => {
    expect(relayStart(REAL)).toEqual({ answered: true, usageLimited: false });
  });

  it("is a usage limit before any answer on a 429 of the provider, never on a refusal of the gateway", () => {
    expect(relayStart(without(lines(), { ...NOT_SERVED, status: 429 }))).toEqual({ answered: false, usageLimited: true });
    expect(relayStart(without(lines(), NOT_SERVED))).toEqual({ answered: false, usageLimited: false });
    expect(relayStart(plus({ ...NOT_SERVED, status: 429 }))).toEqual({ answered: true, usageLimited: false });
  });
});

describe("the log of the tool, a second witness (B4)", () => {
  it("names the models it shows that the gateway never served", () => {
    expect(witness(["claude-sonnet-5-5", "claude-opus-5-5", "claude-opus-5-5"], gatewaySession(REAL, DECLARED))).toEqual(["claude-opus-5-5"]);
    expect(witness(["claude-sonnet-5-5"], gatewaySession(REAL, DECLARED))).toEqual([]);
  });
});

describe("a log that stopped counting the refusals (revue de spec de #256)", () => {
  it("says so in the calls of the run", () => {
    expect(gatewaySession(`${REAL}${JSON.stringify({ kind: "truncated", of: "request" })}\n`, DECLARED).calls).toMatchObject({ refusedTruncated: true });
  });
});
