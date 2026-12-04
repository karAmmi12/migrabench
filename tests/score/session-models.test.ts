// Modèles et effort relevés dans le journal de l'agent, et constat « modèle
// substitué » (spec de l'étape 6, « Configuration `configuration/2` » ;
// revue de conception de #233, points C1 à C4, validée par Karim le 04/12,
// C1 corrigé : modèles annexes déclarés).
//
// Fixture : le vrai journal du candidat d'essai,
// fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl
// (Claude Code 2.1.332, #126, expurgé par trial:redact). Les témoins en sont
// des variantes : seuls changent les champs nommés par chaque test.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { ScoreError } from "../../score/input.ts";
import { sessionModels, substitution } from "../../score/session-models.ts";

const JOURNAL = readFileSync(join(ROOT, "fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl"), "utf8");
const DECLARED = { model: "claude-sonnet-5-5", annexModels: [] as string[], effort: "high" };

// Variante du journal : `change` modifie chaque ligne, objet JSON.
function edited(change: (line: Record<string, unknown>) => void, journal = JOURNAL): string {
  return journal
    .split("\n")
    .map((text) => {
      if (text.trim() === "") return text;
      const line = JSON.parse(text) as Record<string, unknown>;
      change(line);
      return JSON.stringify(line);
    })
    .join("\n");
}

const message = (line: Record<string, unknown>) => line["message"] as Record<string, unknown>;
const isAssistant = (line: Record<string, unknown>) => line["type"] === "assistant";

describe("the models of a Claude Code journal (C1, C2)", () => {
  it("reads the model of the session and of the main thread, and no annex model, in the real journal", () => {
    expect(sessionModels("claude-code", JOURNAL)).toEqual({ main: ["claude-sonnet-5-5"], annex: [], outputTokens: { total: 49399, annex: 0 } });
  });

  it("does not read the effort: Claude Code 2.1.332 writes only per_turn_effort_active (C2)", () => {
    expect(sessionModels("claude-code", JOURNAL).effort).toBeUndefined();
  });

  it("counts a model of a subagent message, and of modelUsage outside the main thread, as an annex model", () => {
    let first = true;
    const journal = edited((line) => {
      if (isAssistant(line) && first) {
        first = false;
        line["parent_tool_use_id"] = "toolu_subagent";
        message(line)["model"] = "claude-haiku-5-5";
      }
      if (line["type"] === "result") {
        const usage = line["modelUsage"] as Record<string, Record<string, unknown>>;
        usage["claude-haiku-5-5"] = { ...usage["claude-sonnet-5-5"], outputTokens: 601 };
      }
    });
    expect(sessionModels("claude-code", journal)).toEqual({ main: ["claude-sonnet-5-5"], annex: ["claude-haiku-5-5"], outputTokens: { total: 50000, annex: 601 } });
  });

  it("reads a model change on the main thread as a second main model", () => {
    let count = 0;
    const journal = edited((line) => {
      if (isAssistant(line) && ++count === 10) message(line)["model"] = "claude-opus-5-5";
    });
    expect(sessionModels("claude-code", journal).main).toEqual(["claude-sonnet-5-5", "claude-opus-5-5"]);
  });

  it("reads a partial journal, without a result line, without the output tokens", () => {
    const partial = JOURNAL.split("\n").slice(0, 20).join("\n");
    expect(sessionModels("claude-code", partial)).toEqual({ main: ["claude-sonnet-5-5"], annex: [] });
  });

  it("refuses a journal without an init line, an unreadable journal, and a tool without a model reader (C4)", () => {
    const noInit = edited((line) => {
      if (line["subtype"] === "init") line["subtype"] = "other";
    });
    expect(() => sessionModels("claude-code", noInit)).toThrow(ScoreError);
    expect(() => sessionModels("claude-code", `${JOURNAL}\nnot json`)).toThrow("is not readable");
    expect(() => sessionModels("antigravity-cli", JOURNAL)).toThrow("Tool antigravity-cli has no model reader");
  });
});

describe("the finding « model substituted » (C1 to C3)", () => {
  it("finds none on the real journal against its declaration, and says the effort is not checked", () => {
    expect(substitution(DECLARED, sessionModels("claude-code", JOURNAL))).toEqual({ substituted: false, models: [], effortChecked: false });
  });

  it("finds a journal whose model differs from the declaration (witness of the issue)", () => {
    const journal = edited((line) => {
      if (line["subtype"] === "init") line["model"] = "claude-haiku-5-5";
      if (isAssistant(line)) message(line)["model"] = "claude-haiku-5-5";
    });
    expect(substitution(DECLARED, sessionModels("claude-code", journal))).toEqual({ substituted: true, models: ["claude-haiku-5-5"], effortChecked: false });
  });

  it("compares the exact identifier, without aliases (C3)", () => {
    expect(substitution({ ...DECLARED, model: "sonnet" }, sessionModels("claude-code", JOURNAL)).substituted).toBe(true);
  });

  it("finds an annex model that the configuration does not allow, and lets a declared one pass (C1 corrected)", () => {
    const models = { main: ["claude-sonnet-5-5"], annex: ["claude-haiku-5-5"] };
    expect(substitution(DECLARED, models)).toEqual({ substituted: true, models: ["claude-haiku-5-5"], effortChecked: false });
    expect(substitution({ ...DECLARED, annexModels: ["claude-haiku-5-5"] }, models)).toEqual({ substituted: false, models: [], effortChecked: false });
  });

  it("compares the effort when the journal writes it", () => {
    expect(substitution(DECLARED, { main: ["claude-sonnet-5-5"], annex: [], effort: "high" })).toEqual({ substituted: false, models: [], effortChecked: true });
    expect(substitution(DECLARED, { main: ["claude-sonnet-5-5"], annex: [], effort: "medium" })).toEqual({ substituted: true, models: [], effortChecked: true, effort: "medium" });
  });
});
