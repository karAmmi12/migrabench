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
// Sommes relevées à part sur les 45 requêtes servies : promptTokenCount
// 1 531 547 dont cachedContentTokenCount 1 375 764, candidatesTokenCount
// 10 401 et thoughtsTokenCount 13 576. duration_seconds : 378.78145712.
const TOKENS = { inputTokens: 155783, cacheReadTokens: 1375764, outputTokens: 23977, thinkingTokens: 13576 };
const VALUES = { durationMs: 378781, ...TOKENS };
const served = parse(GATEWAY).filter((line) => line["kind"] === "request" && line["status"] === 200 && line["completed"] === true);
// Le journal de la passerelle, l'usage de chaque requête servie transformé.
const usage = (change: (usage: Line) => Line) => write(parse(GATEWAY).map((line) => (line["usage"] === undefined ? line : { ...line, usage: change(line["usage"]) })));
// Le journal de la passerelle, la ligne de la requête servie `rank` transformée.
const request = (rank: number, change: (line: Line) => Line) => {
  let seen = 0;
  return write(parse(GATEWAY).map((line) => (line["status"] === 200 && line["completed"] === true && seen++ === rank ? change(line) : line)));
};
const without = (...fields: string[]) => (one: Line) => Object.fromEntries(Object.entries(one).filter(([key]) => !fields.includes(key)));
// `null` : aucun journal de la passerelle.
const cost = (gateway: string | null = GATEWAY, journal = JOURNAL) => agentCost("antigravity-cli", { path: `${RUN}/session.jsonl`, text: journal }, { access: "api-key", ...(gateway === null ? {} : { gateway }) });

describe("the cost of the real run of Antigravity CLI", () => {
  it("is read in the log of the gateway, the input without the cache read and the output with the thinking", () => {
    const found = cost();

    expect(journalName("antigravity-cli")).toBe("session.jsonl");
    expect(served).toHaveLength(45);
    expect(found.values).toEqual(VALUES);
    expect(found.notMeasured).toEqual(["not-exposed"]);
  });

  // Les sens ne sont pas devinés : le total de l'outil ne colle qu'avec le
  // cache hors de l'entrée et la réflexion dans la sortie.
  it("agrees with the report of the tool, whose total leaves the cache out of the input", () => {
    const report = parse(JOURNAL).at(-1)?.["result"]["usage"];

    expect(report).toMatchObject({ input_tokens: 155783, cache_read_tokens: 1375764, output_tokens: 23977, thinking_tokens: 13576, total_tokens: 179760 });
    expect(cost().values).toMatchObject(TOKENS);
  });

  it("takes the tokens of the gateway, not those the journal of the tool declares", () => {
    const forged = parse(JOURNAL).map((line) => (line["event"] === "result" ? { ...line, result: { ...line["result"], usage: { input_tokens: 1, output_tokens: 1, thinking_tokens: 1, cache_read_tokens: 1, total_tokens: 2 } } } : line));

    expect(cost(GATEWAY, write(forged)).values).toEqual(VALUES);
  });

  // Le journal de l'outil est sur la sortie de l'agent : rien de ce qu'il y
  // écrit n'efface ce que la passerelle a vu.
  it("keeps the tokens of the gateway whatever lines the journal of the tool holds", () => {
    const noise = `not json\n[1]\n${JOURNAL}{"event":\n`;

    expect(cost(GATEWAY, noise)).toMatchObject({ values: VALUES, notMeasured: ["not-exposed"] });
    expect(cost(GATEWAY, write(parse(JOURNAL).filter((line) => line["event"] !== "init")))).toMatchObject({ values: TOKENS, notMeasured: ["unknown-format", "not-exposed"] });
    expect(cost(GATEWAY, "not json\n")).toMatchObject({ values: TOKENS, notMeasured: ["unknown-format", "not-exposed"] });
  });

  it("is not measured without the log of the gateway", () => {
    expect(cost(null)).toMatchObject({ values: {}, notMeasured: ["no-gateway-log"] });
    expect(agentCost("antigravity-cli", { path: "session.jsonl", text: JOURNAL })).toMatchObject({ values: {}, notMeasured: ["no-gateway-log"] });
    expect(cost("not a log\n")).toMatchObject({ values: {}, notMeasured: ["unreadable"] });
    expect(cost(write(parse(GATEWAY).filter((line) => line["status"] !== 200)))).toMatchObject({ values: {}, notMeasured: ["no-result"] });
  });

  // Un décompte de jetons n'est pas une réponse du modèle, même quand sa
  // requête cite une route de génération.
  it("counts only the requests that make the model answer, served in full", () => {
    const [first] = served as [Line];
    const extra = [
      { ...first, path: "/v1beta/models/gemini-3.5-flash-lite:countTokens" },
      { ...first, path: "/v1beta/models/gemini-3.5-flash-lite:countTokens?then=:generateContent" },
      { ...first, completed: false },
      { ...first, allowed: false },
    ];

    expect(cost(`${GATEWAY}${write(extra)}\n`).values).toEqual(VALUES);
  });

  it("does not count the usage of a request the provider refused for its quota", () => {
    const [first] = served as [Line];
    const refused = parse(GATEWAY).map((line) => (line["status"] === 429 ? { ...line, usage: first["usage"] } : line));

    expect(refused.filter((line) => line["status"] === 429 && line["usage"] !== undefined)).toHaveLength(7);
    expect(cost(write(refused)).values).toEqual(VALUES);
  });

  // Une somme à laquelle manque une requête n'est pas une mesure.
  it.each([
    ["no usage at all", ({ usage: _, ...line }: Line) => line],
    ["no prompt count", (line: Line) => ({ ...line, usage: without("promptTokenCount")(line["usage"]) })],
    ["no total", (line: Line) => ({ ...line, usage: without("totalTokenCount")(line["usage"]) })],
  ])("reads no token when one served request has %s", (_, change) => {
    const found = cost(request(10, change));

    expect(found.values).toEqual({ durationMs: 378781 });
    expect(found.notMeasured).toEqual(["missing-field", "not-exposed"]);
  });

  // La première réponse du run n'a rien lu du cache et ne le dit pas : son
  // usage est complet, son cache vaut zéro.
  it("takes the cache field a complete usage leaves out for zero", () => {
    expect(served.filter((line) => line["usage"]["cachedContentTokenCount"] === undefined)).toHaveLength(1);
    expect(cost().values).toMatchObject({ inputTokens: 155783, cacheReadTokens: 1375764 });
  });

  it("reads no input when no request says what it read from the cache: its share of the prompt is unknown", () => {
    const found = cost(usage(without("cachedContentTokenCount", "cacheTokensDetails")));

    expect(found.values).toEqual({ durationMs: 378781, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["missing-field", "not-exposed"]);
  });

  // Le détail du cache sans son compte : les deux champs de la réponse se
  // contredisent.
  it("reads neither input nor cache when a request details a cache it does not count", () => {
    expect(served[10]?.["usage"]["cacheTokensDetails"]).toBeDefined();
    const found = cost(request(10, (line) => ({ ...line, usage: without("cachedContentTokenCount")(line["usage"]) })));

    expect(found.values).toEqual({ durationMs: 378781, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["inconsistent-usage", "not-exposed"]);
  });

  it("reads no input when the cache read it could not publish is zero", () => {
    const found = cost(usage((one) => ({ ...one, cachedContentTokenCount: 0 })));

    expect(found.values).toEqual({ durationMs: 378781, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["zero-unconfirmed", "not-exposed"]);
  });

  // Les totaux resteraient cohérents : le contrôle est fait requête par requête.
  it("reads neither input nor cache when one request read more from the cache than its prompt", () => {
    const found = cost(request(10, (line) => ({ ...line, usage: { ...line["usage"], cachedContentTokenCount: line["usage"]["promptTokenCount"] + 1 } })));

    expect(found.values).toEqual({ durationMs: 378781, outputTokens: 23977, thinkingTokens: 13576 });
    expect(found.notMeasured).toEqual(["inconsistent-usage", "not-exposed"]);
  });

  // Une réponse sans son champ de réflexion ne vaut zéro que si son total le
  // confirme.
  it("does not take a missing count for zero when the total of the request says otherwise", () => {
    const found = cost(usage(without("thoughtsTokenCount")));

    expect(found.values).toEqual({ durationMs: 378781, inputTokens: 155783, cacheReadTokens: 1375764 });
    expect(found.notMeasured).toEqual(["missing-field", "not-exposed"]);
  });

  it("reads no output when the counts of a request do not add up to its total", () => {
    const found = cost(request(10, (line) => ({ ...line, usage: { ...line["usage"], totalTokenCount: line["usage"]["totalTokenCount"] + 1 } })));

    expect(found.values).toEqual({ durationMs: 378781, inputTokens: 155783, cacheReadTokens: 1375764 });
    expect(found.notMeasured).toEqual(["inconsistent-usage", "not-exposed"]);
  });

  it("takes a thinking of zero that every total confirms for a measure", () => {
    const found = cost(usage((one) => ({ ...one, thoughtsTokenCount: 0, totalTokenCount: one["promptTokenCount"] + one["candidatesTokenCount"] })));

    expect(found.values).toEqual({ ...VALUES, outputTokens: 10401, thinkingTokens: 0 });
    expect(found.notMeasured).toEqual(["not-exposed"]);
  });

  // La réflexion est une part de la sortie : sans sortie relevée, pas de
  // réflexion.
  it("reads no thinking when it reads no output", () => {
    const found = cost(usage((one) => ({ ...one, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: one["promptTokenCount"] })));

    expect(found.values).toEqual({ durationMs: 378781, inputTokens: 155783, cacheReadTokens: 1375764 });
    expect(found.notMeasured).toEqual(["zero-unconfirmed", "not-exposed"]);
  });

  // Un total à zéro sur une réponse servie ne confirme rien.
  it("does not take a zero for a measure", () => {
    const found = cost(usage((one) => ({ ...one, promptTokenCount: 0, cachedContentTokenCount: 0, candidatesTokenCount: 0, thoughtsTokenCount: 0, totalTokenCount: 0 })));

    expect(found.values).toEqual({ durationMs: 378781 });
    expect(found.notMeasured).toEqual(["zero-unconfirmed", "not-exposed"]);
  });

  it.each([0, 0.0004])("does not take a declared duration of %s second for a measure", (seconds) => {
    const stopped = parse(JOURNAL).map((line) => (line["event"] === "result" ? { ...line, result: { ...line["result"], duration_seconds: seconds } } : line));

    expect(cost(GATEWAY, write(stopped))).toMatchObject({ values: TOKENS, notMeasured: ["zero-unconfirmed", "not-exposed"] });
    expect(cost(GATEWAY, write(stopped)).values).not.toHaveProperty("durationMs");
  });

  it("keeps the tokens of a run without a report, and says it has none", () => {
    const found = cost(GATEWAY, write(parse(JOURNAL).filter((line) => line["event"] !== "result")));

    expect(found.values).toEqual(TOKENS);
    expect(found.notMeasured).toEqual(["no-result", "not-exposed"]);
  });
});

describe("the model of the real run of Antigravity CLI", () => {
  it("is the declared one, with its effort, as the gateway served it", () => {
    const session = sessionModels("antigravity-cli", JOURNAL, { access: "api-key", gateway: GATEWAY, toolLog: TOOL_LOG, model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite" });

    expect(session).toMatchObject({ main: ["gemini-3.5-flash-lite"], annex: [], effort: "high", witness: [] });
    expect(session.outputTokens).toEqual({ total: 23977, annex: 0 });
    // Somme des `durationMs` des 45 requêtes servies, relevée à part.
    expect(session.modelApiMs).toBe(81014);
    expect(session.calls?.served).toBe(45);
    // Le même prédicat que le coût : une route citée dans la chaîne de requête
    // ne fait pas répondre le modèle.
    const counting = { ...served[0], path: "/v1beta/models/gemini-3.5-flash-lite:countTokens?then=:generateContent" };
    expect(sessionModels("antigravity-cli", JOURNAL, { access: "api-key", gateway: `${GATEWAY}${JSON.stringify(counting)}\n`, toolLog: TOOL_LOG, model: "gemini-3.5-flash-lite", apiModel: "gemini-3.5-flash-lite" }).calls?.served).toBe(45);
    expect(substitution({ model: "gemini-3.5-flash-lite", annexModels: [], effort: "high" }, session)).toEqual({ substituted: false, models: [], effortChecked: true });
  });
});
