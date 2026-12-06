// Une configuration d'un outil au relais, lue par le score (#256) : le journal
// de la passerelle est exigé et fait foi, celui de l'outil est un témoin.
import { describe, expect, it } from "vitest";
import { checkConfigurationHistory, inRelaunchBudget } from "../../score/configuration.ts";
import { sessionModels, sessionStart } from "../../score/session-models.ts";
import { configurationFile, substitutedJournal, TRIAL_JOURNAL } from "./agent-records.ts";
import { geminiRelay, RELAY_LOG, substitutedRelay, unservedRelay } from "./relay-fixtures.ts";

const CONTEXT = { access: "subscription" as const, model: "claude-sonnet-5-5", annexModels: [], gateway: RELAY_LOG };

describe("the model of a run behind the relay", () => {
  it("is read in the log of the gateway, the journal of the tool as a witness", () => {
    expect(sessionModels("claude-code", substitutedJournal(), CONTEXT)).toMatchObject({ main: ["claude-sonnet-5-5"], effort: "high", witness: ["claude-haiku-5-5"] });
    expect(sessionModels("claude-code", TRIAL_JOURNAL, CONTEXT).witness).toEqual([]);
  });

  it("does not need a readable journal of the tool (B4)", () => {
    expect(sessionModels("claude-code", "garbage", CONTEXT)).toMatchObject({ main: ["claude-sonnet-5-5"], witness: [] });
  });

  it("cannot be checked without the log of the gateway", () => {
    const { gateway: _, ...without } = CONTEXT;
    expect(() => sessionModels("claude-code", TRIAL_JOURNAL, without)).toThrow("no log of the bench gateway");
  });

  it("is read for Antigravity under its declared name, the name of the API being exact", () => {
    const context = { access: "api-key" as const, model: "gemini-4-hydrogen-high", apiModel: "gemini-4-hydrogen", annexModels: [], gateway: geminiRelay() };

    expect(sessionModels("antigravity-cli", '{"event":"init","init":{"model":"gemini-4-hydrogen-high"}}', context)).toMatchObject({ main: ["gemini-4-hydrogen-high"], witness: [] });
  });

  it("starts with the journal of the tool, and answers only at the gateway (B5)", () => {
    expect(sessionStart("claude-code", TRIAL_JOURNAL, { ...CONTEXT, gateway: unservedRelay(500) })).toEqual({ started: true, answered: false });
    expect(sessionStart("claude-code", TRIAL_JOURNAL, CONTEXT)).toEqual({ started: true, answered: true });
    expect(sessionStart("antigravity-cli", '{"event":"init","init":{}}', CONTEXT)).toEqual({ started: true, answered: true });
  });
});

describe("the relaunch budget of a stop behind the relay", () => {
  const configuration = configurationFile("claude-code-without-framing", "candidates/claude-code-without-framing", "results/campaigns/x.json");
  const stop = { cause: "interrupted" };

  it("leaves out a stop whose log of the gateway shows a substitution, never one the journal of the tool alone shows", () => {
    expect(inRelaunchBudget(configuration, stop, TRIAL_JOURNAL, substitutedRelay())).toBe(false);
    expect(inRelaunchBudget(configuration, stop, substitutedJournal(), RELAY_LOG)).toBe(true);
  });
});

describe("the declared names of a configuration", () => {
  const file = configurationFile("antigravity-cli-without-framing", "candidates/antigravity-cli-without-framing", "results/campaigns/x.json", {}, { apiModel: "gemini-4-hydrogen" });

  const changes = { apiModel: "gemini-4-neon", servedModels: ["gemini-4-neon"], customModel: true } as const;

  it.each(["apiModel", "servedModels", "customModel"] as const)("freezes %s with the rest of the declaration", (field) => {
    const changed = { ...file, [field]: changes[field], runs: [`${file.directory}/run-01`] };
    const history = { file: "c.json", versions: [{ commit: "a", text: JSON.stringify(file) }, { commit: "b", text: JSON.stringify(changed) }], modified: false, deleted: [], addedIn: () => "b", isAncestor: () => true };

    expect(() => checkConfigurationHistory(changed, history)).toThrow("do not change after the first run");
  });
});
