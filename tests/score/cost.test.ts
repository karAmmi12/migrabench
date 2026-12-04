// Coût d'un run (#225) : ce que le journal de l'agent dit de son lancement.
//
// Entrées : les vrais journaux expurgés du candidat d'essai
// claude-code-20261126 (provenance/session.jsonl et probe.jsonl, Claude Code
// 2.1.332, lancements du 26/11/2026, PROVENANCE.md du même dossier). Les
// variantes en retirent ou en changent des lignes ; aucune ligne n'est écrite
// de mémoire. Les valeurs attendues sont celles de PROVENANCE.md, relevées
// au #126, et la ligne `result` de probe.jsonl.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { agentCost, journalName } from "../../score/cost.ts";

const PROVENANCE = "fixtures/trial-candidates/claude-code-20261126/provenance";
const read = (name: string) => readFileSync(join(ROOT, PROVENANCE, name), "utf8");
const SESSION = read("session.jsonl");
const lines = (journal: string) => journal.split("\n").filter((line) => line !== "");
const journal = (text: string, name = "session.jsonl") => ({ path: `${PROVENANCE}/${name}`, text });
const cost = (text: string, tool = "claude-code") => agentCost(tool, journal(text));

type Line = Record<string, any>;
// Variante : `change` modifie la ligne `result`, la seule ligne retouchée.
const withResult = (change: (result: Line) => void, source = SESSION) =>
  lines(source)
    .map((line) => {
      const parsed = JSON.parse(line) as Line;
      if (parsed["type"] !== "result") return line;
      change(parsed);
      return JSON.stringify(parsed);
    })
    .join("\n");
const resultLine = (source: string) => lines(source).find((line) => (JSON.parse(line) as Line)["type"] === "result") as string;
const without = (type: string) => lines(SESSION).filter((line) => (JSON.parse(line) as Line)["type"] !== type).join("\n");

const NOTHING = { values: {} };

describe("the cost of a run, from the real journal of Claude Code", () => {
  it("is the durations, tokens and declared cost of its result line, as PROVENANCE.md recorded them", () => {
    expect(cost(SESSION)).toEqual({
      tool: "claude-code",
      journal: { path: `${PROVENANCE}/session.jsonl`, digest: "sha256:a19dc7eb172e52fd91a9c5c5f9cb0807a2f5234d309aac8a9bd47d431c74aee3" },
      toolVersion: "2.1.332",
      costBasis: ["list"],
      values: {
        durationMs: 332462,
        durationApiMs: 312979,
        inputTokens: 38,
        cacheCreationTokens: 83220,
        cacheReadTokens: 1230614,
        outputTokens: 49399,
        thinkingTokens: 17523,
        declaredCostUsd: 0.9500074000000001,
      },
      notMeasured: [],
    });
  });

  it("reads the probe journal of the same candidate too", () => {
    expect(agentCost("claude-code", journal(read("probe.jsonl"), "probe.jsonl")).values).toMatchObject({ durationMs: 1260, inputTokens: 2, outputTokens: 10, thinkingTokens: 0, declaredCostUsd: 0.023807699999999998 });
  });

  // La documentation : `usage` ignore les sous-agents, `modelUsage` les
  // compte, modèle par modèle.
  it("adds the tokens of every model of modelUsage, never those of usage", () => {
    const probe = JSON.parse(resultLine(read("probe.jsonl"))) as Line;
    const two = withResult((result) => {
      result["modelUsage"]["another-model"] = probe["modelUsage"]["claude-sonnet-5-5"];
    });
    expect(cost(two).values).toMatchObject({ inputTokens: 40, outputTokens: 49409, cacheReadTokens: 1242451, cacheCreationTokens: 88850, thinkingTokens: 17523 });
  });
});

describe("a cost that is not measured, never 0 nor a guess", () => {
  it("for a journal without a result line: the witness of #225", () => {
    expect(cost(without("result"))).toMatchObject({ ...NOTHING, notMeasured: ["no-result"] });
  });

  it("for a missing journal", () => {
    expect(agentCost("claude-code", { path: `${PROVENANCE}/session.jsonl` })).toEqual({ tool: "claude-code", values: {}, notMeasured: ["no-journal"] });
  });

  it("for a journal cut in the middle of a line", () => {
    expect(cost(SESSION.slice(0, SESSION.length - 200))).toMatchObject({ ...NOTHING, notMeasured: ["unreadable"] });
  });

  // Le format d'un autre outil n'est pas vérifié sur une vraie exécution :
  // même un journal de la forme de Claude Code n'est pas lu pour lui.
  it.each(["gemini-cli", "antigravity-cli", "unknown-tool"])("for %s, which has no reader", (tool) => {
    expect(journalName(tool)).toBeUndefined();
    expect(cost(SESSION, tool)).toEqual({ tool, values: {}, notMeasured: ["unknown-format"] });
  });

  it("for a journal that is not one of Claude Code", () => {
    expect(cost(without("system"))).toMatchObject({ ...NOTHING, notMeasured: ["unknown-format"] });
  });

  it("when the agent went on working after the last result line", () => {
    const assistant = lines(SESSION).find((line) => (JSON.parse(line) as Line)["type"] === "assistant") as string;
    expect(cost(`${SESSION}${assistant}\n`)).toMatchObject({ ...NOTHING, notMeasured: ["unfinished"] });
  });

  it("when a crash result carries zeroes", () => {
    const crash = withResult((result) => {
      result["subtype"] = "error_during_execution";
      result["total_cost_usd"] = 0;
      result["modelUsage"] = {};
    });
    expect(cost(crash)).toMatchObject({ ...NOTHING, notMeasured: ["zeroed"] });
  });

  it("for a field the result line lacks, and only for it", () => {
    const partial = cost(
      withResult((result) => {
        delete result["total_cost_usd"];
        delete result["modelUsage"]["claude-sonnet-5-5"]["thinkingTokens"];
      }),
    );
    expect(partial.values).not.toHaveProperty("declaredCostUsd");
    expect(partial.values).not.toHaveProperty("thinkingTokens");
    expect(partial.values).toMatchObject({ durationMs: 332462, outputTokens: 49399 });
    expect(partial.notMeasured).toEqual(["missing-field"]);
  });

  it("for the tokens of an empty modelUsage, which are not 0", () => {
    const empty = cost(withResult((result) => (result["modelUsage"] = {})));
    expect(empty.values).toEqual({ durationMs: 332462, durationApiMs: 312979, declaredCostUsd: 0.9500074000000001 });
  });
});

describe("the findings of the review of #225", () => {
  it("measures nothing when a new turn opened after the last result, even before the agent spoke", () => {
    const init = lines(SESSION).find((line) => (JSON.parse(line) as Line)["subtype"] === "init") as string;
    expect(cost(`${SESSION}${init}\n`)).toMatchObject({ ...NOTHING, notMeasured: ["unfinished"] });
  });

  it("measures nothing of a crash whose cost is zeroed, even with tokens left", () => {
    const crash = withResult((result) => {
      result["subtype"] = "error_during_execution";
      result["total_cost_usd"] = 0;
    });
    expect(cost(crash)).toMatchObject({ ...NOTHING, notMeasured: ["zeroed"] });
  });

  it("gives no partial token sum when an entry of modelUsage is not an object", () => {
    const partial = cost(withResult((result) => (result["modelUsage"]["another-model"] = null)));
    expect(partial.values).toEqual({ durationMs: 332462, durationApiMs: 312979, declaredCostUsd: 0.9500074000000001 });
    expect(partial.notMeasured).toEqual(["missing-field"]);
  });
});

// Un travail en arrière-plan relance un tour, qui écrit sa ligne `result` :
// `total_cost_usd` et `modelUsage` y sont cumulés (documentation, « read the
// latest result ») ; la portée des durées n'y est pas documentée.
describe("a journal with several result lines", () => {
  it("takes tokens and cost from the last one, and measures no duration", () => {
    const last = JSON.parse(resultLine(SESSION)) as Line;
    last["total_cost_usd"] = 2;
    const several = cost(`${SESSION}${JSON.stringify(last)}\n`);
    expect(several.values).toEqual({ inputTokens: 38, cacheCreationTokens: 83220, cacheReadTokens: 1230614, outputTokens: 49399, thinkingTokens: 17523, declaredCostUsd: 2 });
    expect(several.notMeasured).toEqual(["several-results"]);
  });
});
