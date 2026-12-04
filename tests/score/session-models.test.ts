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
import { sessionModels, substitution } from "../../score/session-models.ts";
import { RELAY_LOG, substitutedRelay } from "./relay-fixtures.ts";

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

// Depuis #256, Claude Code est au relais : son journal n'est qu'un témoin,
// le modèle vient du journal de la passerelle (tests/score/relay-fixtures.ts).
const context = (gateway = RELAY_LOG) => ({ access: "subscription" as const, model: "claude-sonnet-5-5", annexModels: [], gateway });
const read = (journal: string, gateway?: string) => sessionModels("claude-code", journal, context(gateway));

describe("the journal of Claude Code, a witness (#256, B4)", () => {
  it("names no model the gateway did not serve, in the real journal", () => {
    expect(read(JOURNAL)).toMatchObject({ main: ["claude-sonnet-5-5"], annex: [], witness: [] });
  });

  it("names the models of its init line, of its messages and of modelUsage, an unreadable line aside", () => {
    let count = 0;
    const journal = edited((line) => {
      if (isAssistant(line) && ++count === 10) message(line)["model"] = "claude-opus-5-5";
      if (line["type"] === "result") (line["modelUsage"] as Record<string, unknown>)["claude-haiku-5-5"] = {};
    });
    expect(read(`${journal}\nnot json`).witness).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
  });

  it("refuses a tool without a model reader", () => {
    expect(() => sessionModels("aider", JOURNAL)).toThrow("Tool aider has no model reader");
  });
});

describe("the finding « model substituted » (C1 to C3)", () => {
  it("finds none on the real logs against their declaration, the effort checked", () => {
    expect(substitution(DECLARED, read(JOURNAL))).toEqual({ substituted: false, models: [], effortChecked: true });
  });

  it("finds a provider that answers with another model (witness of the issue)", () => {
    expect(substitution(DECLARED, read(JOURNAL, substitutedRelay()))).toEqual({ substituted: true, models: ["claude-haiku-5-5"], effortChecked: true });
  });

  it("compares the exact identifier, without aliases (C3)", () => {
    expect(substitution({ ...DECLARED, model: "sonnet" }, read(JOURNAL)).substituted).toBe(true);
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
