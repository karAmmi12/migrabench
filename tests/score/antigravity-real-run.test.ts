// Lecteurs d'Antigravity CLI sur le vrai journal expurgé du run de contrôle
// 20261206T220439Z (#235 ; ADR 0013) : Antigravity CLI 1.5.24,
// gemini-3.5-flash-lite par la clé gratuite d'AI Studio, derrière la
// passerelle du banc (banc à 0258935, fusion de #268). Les fichiers sont lus en
// place. La passerelle fait foi pour les jetons ; le journal de l'outil en est
// la confrontation. Les journaux modifiés par un test sont dérivés de ces
// fichiers, jamais écrits de mémoire.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentCost, journalName } from "../../score/cost.ts";
import { sessionModels, substitution } from "../../score/session-models.ts";
import { ROOT } from "../../shared/root.ts";

const RUN = "fixtures/control-runs/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance";
const read = (file: string) => readFileSync(join(ROOT, RUN, file), "utf8");
const JOURNAL = read("session.jsonl");
const GATEWAY = read("gateway.jsonl");
const TOOL_LOG = read("tool.log");
type Line = Record<string, any>;
const parse = (text: string): Line[] => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
const write = (lines: Line[]) => lines.map((line) => JSON.stringify(line)).join("\n");
const served = parse(GATEWAY).filter((line) => line["kind"] === "request" && line["status"] === 200 && line["completed"] === true);
// Le journal de la passerelle, l'usage de chaque requête servie transformé.
const usage = (change: (usage: Line) => Line) => write(parse(GATEWAY).map((line) => (line["usage"] === undefined ? line : { ...line, usage: change(line["usage"]) })));
const without = (...fields: string[]) => (one: Line) => Object.fromEntries(Object.entries(one).filter(([key]) => !fields.includes(key)));
// `null` : aucun journal de la passerelle.
const cost = (gateway: string | null = GATEWAY, journal = JOURNAL) => agentCost("antigravity-cli", { path: `${RUN}/session.jsonl`, text: journal }, { access: "api-key", ...(gateway === null ? {} : { gateway }) });

describe("the cost of the real run of Antigravity CLI", () => {
  // Sommes relevées à part sur les 45 requêtes servies : promptTokenCount
  // 1 531 547 dont cachedContentTokenCount 1 375 764, candidatesTokenCount
  // 10 401 et thoughtsTokenCount 13 576. duration_seconds : 378.78145712.
  it("is read in the log of the gateway, the input without the cache read and the output with the thinking", () => {
    const found = cost();

    expect(journalName("antigravity-cli")).toBe("session.jsonl");
    expect(served).toHaveLength(45);
    expect(found.values).toEqual({ durationMs: 378781, inputTokens: 155783, cacheReadTokens: 1375764, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["not-exposed"]);
  });

  // Les sens ne sont pas devinés : le total de l'outil ne colle qu'avec le
  // cache hors de l'entrée et la réflexion dans la sortie.
  it("agrees with the report of the tool, whose total leaves the cache out of the input", () => {
    const report = parse(JOURNAL).at(-1)?.["result"]["usage"];
    const { values } = cost();

    expect(values).toMatchObject({ inputTokens: report["input_tokens"], cacheReadTokens: report["cache_read_tokens"], outputTokens: report["output_tokens"], thinkingTokens: report["thinking_tokens"] });
    expect(report["input_tokens"] + report["output_tokens"]).toBe(report["total_tokens"]);
  });

  it("takes the tokens of the gateway, not those the journal of the tool declares", () => {
    const forged = parse(JOURNAL).map((line) => (line["event"] === "result" ? { ...line, result: { ...line["result"], usage: { input_tokens: 1, output_tokens: 1, thinking_tokens: 1, cache_read_tokens: 1, total_tokens: 2 } } } : line));

    expect(cost(GATEWAY, write(forged)).values).toEqual(cost().values);
  });

  it("is not measured without the log of the gateway", () => {
    expect(cost(null)).toMatchObject({ values: {}, notMeasured: ["no-gateway-log"] });
    expect(agentCost("antigravity-cli", { path: "session.jsonl", text: JOURNAL })).toMatchObject({ values: {}, notMeasured: ["no-gateway-log"] });
    expect(cost("not a log\n")).toMatchObject({ values: {}, notMeasured: ["unreadable"] });
    expect(cost(write(parse(GATEWAY).filter((line) => line["status"] !== 200)))).toMatchObject({ values: {}, notMeasured: ["no-result"] });
  });

  // Un décompte de jetons n'est pas une réponse du modèle.
  it("counts only the requests that make the model answer, served in full", () => {
    const [first] = served as [Line];
    const extra = [{ ...first, path: "/v1beta/models/gemini-3.5-flash-lite:countTokens" }, { ...first, completed: false }, { ...first, allowed: false }];

    expect(cost(`${GATEWAY}${write(extra)}\n`).values).toEqual(cost().values);
  });

  it("reads no input when no request says what it read from the cache: its share of the prompt is unknown", () => {
    const found = cost(usage(without("cachedContentTokenCount")));

    expect(found.values).toEqual({ durationMs: 378781, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["zero-unconfirmed", "not-exposed"]);
  });

  // Une réponse sans son champ de réflexion ne vaut zéro que si son total le
  // confirme.
  it("does not take a missing count for zero when the total of the request says otherwise", () => {
    const found = cost(usage(without("thoughtsTokenCount")));

    expect(found.values).toEqual({ durationMs: 378781, inputTokens: 155783, cacheReadTokens: 1375764 });
    expect(found.notMeasured).toEqual(["missing-field", "not-exposed"]);
  });

  it("does not take a zero for a measure", () => {
    const found = cost(usage((one) => ({ ...one, promptTokenCount: 0, cachedContentTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 0 })));

    expect(found.values).toEqual({ durationMs: 378781 });
    expect(found.notMeasured).toEqual(["zero-unconfirmed", "not-exposed"]);
  });

  it("keeps the tokens of a run without a report, and says it has none", () => {
    const found = cost(GATEWAY, write(parse(JOURNAL).filter((line) => line["event"] !== "result")));

    expect(found.values).toEqual({ inputTokens: 155783, cacheReadTokens: 1375764, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["no-result", "not-exposed"]);
  });

  it("reads nothing for a journal that is not one of Antigravity CLI", () => {
    expect(cost(GATEWAY, write([{ type: "system" }]))).toMatchObject({ values: {}, notMeasured: ["unknown-format"] });
  });
});

describe("the model of the real run of Antigravity CLI", () => {
  it("is the declared one, with its effort, as the gateway served it", () => {
    const session = sessionModels("antigravity-cli", JOURNAL, { access: "api-key", gateway: GATEWAY, toolLog: TOOL_LOG, model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite" });

    expect(session).toMatchObject({ main: ["gemini-3.5-flash-lite"], annex: [], effort: "high", witness: [] });
    expect(substitution({ model: "gemini-3.5-flash-lite", annexModels: [], effort: "high" }, session)).toEqual({ substituted: false, models: [], effortChecked: true });
  });
});
