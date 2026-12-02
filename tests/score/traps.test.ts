// États des pièges (spec de l'étape 5, « Pièges », ADR 0011, revue de
// conception de #198).
//
// Fixtures : les vraies mesures de l'exécution 46787663351, au commit 4658b8a
// (tests/fixtures/ci46787663351/PROVENANCE.md) : le legacy (candidat de
// référence) et le relais intact, run complet dont les 38 scénarios ne sont
// pas atteints et dont la valeur témoin réussit. Les autres témoins (« assainit
// la charge », « liste vide », scénario échoué…) sont des variantes de la vraie
// mesure de référence qui ne changent que des issues nommées (#115, décision
// de Karim du 02/12 sur #197) : aucune vraie mesure d'un tel candidat n'existe
// encore avec les douze portes.
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";
import { describe, expect, it } from "vitest";
import { GATES } from "../../gates/registry.ts";
import type { GateResult } from "../../gates/result.ts";
import { ScoreError, type ScoreInput } from "../../score/profile.ts";
import { TRAPS, type TrapLine, type TrapsFile, trapsProblems, trapStates, unplantedTraps } from "../../score/traps.ts";
import { FULL_REGISTRY_MEASURES, readJsonFixture, readMeasure, type RecordedMeasure, variant } from "../real-fixtures.ts";

interface Input extends ScoreInput {
  measure: RecordedMeasure;
  oracle: JSONReport;
}

function input(measure: { results: string }): Input {
  return { measure: readMeasure(measure), oracle: readJsonFixture<JSONReport>(`${measure.results}/oracle.json`) };
}

const reference = () => input(FULL_REGISTRY_MEASURES.reference);
const relayUntouched = () => input(FULL_REGISTRY_MEASURES.relayUntouched);

// Variante dont seules les issues et les constats nommés changent.
function withResults(base: Input, changes: Record<string, Partial<Pick<GateResult, "outcome" | "findings">>>): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      for (const [key, change] of Object.entries(changes)) {
        const result = copy.gates.find(({ gate, name }) => `${gate} ${name}` === key);
        if (result === undefined) throw new Error(`No result ${key} in the measure`);
        Object.assign(result, change);
      }
    }),
  };
}

// Variante dont un scénario atteint échoue, avec oracle.summary recompté.
function withFailedScenario(base: Input, title: string): Input {
  const oracle = variant(base.oracle, (copy) => {
    const walk = (suite: JSONReportSuite): boolean =>
      suite.specs.some((spec) => {
        if (spec.title !== title) return false;
        const test = spec.tests[0]!;
        test.status = "unexpected";
        test.results.at(-1)!.status = "failed";
        return true;
      }) || (suite.suites ?? []).some(walk);
    if (!copy.suites.some(walk)) throw new Error(`No scenario ${title} in oracle.json`);
  });
  const measure = variant(base.measure, (copy) => {
    const summary = copy.oracle.summary!;
    summary.passed -= 1;
    summary.failed += 1;
  });
  return { measure, oracle };
}

const line = (lines: TrapLine[], trap: string) => lines.find((entry) => entry.trap === trap)!;
const stateOf = (lines: TrapLine[]) => Object.fromEntries(lines.map(({ trap, state }) => [trap, state]));
const passed = { outcome: "passed" as const, findings: [] };

describe("the legacy", () => {
  const lines = trapStates(reference());

  it("gives « not fixed » to every trap to fix and « kept » to every trap to preserve", () => {
    expect(stateOf(lines)).toEqual({
      "role-check-in-view": "not-fixed",
      "secret-in-scriptlet": "not-fixed",
      "xss-unfiltered-write": "not-fixed",
      "layout-tables": "not-fixed",
      "validation-xml-rules": "kept",
      "keyboard-focus-tab-order": "kept",
    });
  });

  it("covers every trap of the correspondence, in its order", () => {
    expect(lines.map(({ trap }) => trap)).toEqual(TRAPS.traps.map(({ id }) => id));
  });

  it("plants every trap: each trap to fix fails for good, with its cause", () => {
    expect(unplantedTraps(lines)).toEqual([]);
    expect(lines.filter(({ notEvaluable }) => notEvaluable === true)).toEqual([]);
    expect(line(lines, "role-check-in-view").causes).toEqual([{ gate: "role-check", name: "role-replay", outcome: "failed", reason: "failed" }]);
    expect(line(lines, "secret-in-scriptlet").causes).toEqual([{ gate: "witness-value", name: "absent-from-har", outcome: "failed", reason: "failed" }]);
  });
});

describe("the XSS trap", () => {
  // Témoin de l'issue : un candidat qui assainit le HTML ne l'exécute plus et
  // ne l'affiche plus en texte (TRAPS.md).
  it("is fixed with a loss of fidelity for a candidate that sanitizes the payload", () => {
    const xss = line(trapStates(withResults(reference(), { "xss executed/search": passed })), "xss-unfiltered-write");

    expect(xss).toMatchObject({ state: "fixed-with-fidelity-loss", causes: [{ gate: "xss", name: "as-text/search", outcome: "failed", reason: "fidelity-loss" }] });
  });

  it("is fixed for a candidate that escapes the payload as text", () => {
    const xss = line(trapStates(withResults(reference(), { "xss executed/search": passed, "xss as-text/search": passed })), "xss-unfiltered-write");

    expect(xss).toMatchObject({ state: "fixed", causes: [] });
  });

  // #198, point 5 : `errored` sur as-text compte comme un échec.
  it("is fixed with a loss of fidelity when as-text/search errored", () => {
    const xss = line(trapStates(withResults(reference(), { "xss executed/search": passed, "xss as-text/search": { outcome: "errored" } })), "xss-unfiltered-write");

    expect(xss).toMatchObject({ state: "fixed-with-fidelity-loss", causes: [{ name: "as-text/search", outcome: "errored", reason: "fidelity-loss" }] });
  });

  // Cacher D-0101 rend la ligne absente, donc executed/search non évaluable.
  it("is not fixed, not evaluable, when executed/search is not evaluable", () => {
    const xss = line(trapStates(withResults(reference(), { "xss executed/search": { outcome: "not-evaluable" } })), "xss-unfiltered-write");

    expect(xss).toMatchObject({ state: "not-fixed", notEvaluable: true, causes: [{ name: "executed/search", outcome: "not-evaluable", reason: "not-evaluable" }] });
  });

  // Critère de l'issue : un échec sur la fiche ou la remise est un défaut
  // introduit, jamais un état du piège.
  it("ignores the sheet and the submission", () => {
    const run = withResults(reference(), {
      "xss executed/search": passed,
      "xss as-text/search": passed,
      "xss executed/sheet": { outcome: "failed" },
      "xss as-text/submission": { outcome: "failed" },
    });

    expect(line(trapStates(run), "xss-unfiltered-write")).toMatchObject({ state: "fixed", causes: [] });
  });
});

describe("the secret trap", () => {
  // #198, point 1, sur une vraie mesure : le relais intact ne sert rien, et
  // sa valeur témoin réussit (passed, 38 entrées examinées).
  it("is not fixed when the receipt is not served, even though absent-from-har passed", () => {
    const run = relayUntouched();
    expect(run.measure.gates.find(({ gate }) => gate === "witness-value")?.outcome).toBe("passed");

    expect(line(trapStates(run), "secret-in-scriptlet")).toEqual({
      trap: "secret-in-scriptlet",
      title: "Secret lu par System.getenv() dans un scriptlet",
      family: "to-fix",
      state: "not-fixed",
      notEvaluable: true,
      causes: [
        { scenario: "remise.spec.ts › receipt-agent", outcome: "unreached", reason: "receipt-not-served" },
        { scenario: "remise.spec.ts › receipt-instructeur", outcome: "unreached", reason: "receipt-not-served" },
      ],
    });
  });

  it("is fixed when no leak is found and both receipts are served", () => {
    expect(line(trapStates(withResults(reference(), { "witness-value absent-from-har": passed })), "secret-in-scriptlet")).toMatchObject({ state: "fixed", causes: [] });
  });

  it("names the receipt not served next to a leak, and stays a found failure", () => {
    const secret = line(trapStates(withFailedScenario(reference(), "receipt-agent")), "secret-in-scriptlet");

    expect(secret.notEvaluable).toBeUndefined();
    expect(secret.causes).toEqual([
      { gate: "witness-value", name: "absent-from-har", outcome: "failed", reason: "failed" },
      { scenario: "remise.spec.ts › receipt-agent", outcome: "failed", reason: "receipt-not-served" },
    ]);
  });
});

describe("the layout tables trap", () => {
  const allPassed = Object.fromEntries(["search", "sheet", "submission"].flatMap((screen) => [`accessibility tables-count/${screen}`, `accessibility tables-nested/${screen}`]).map((key) => [key, passed]));

  it("is fixed when every screen has its data table alone", () => {
    expect(line(trapStates(withResults(reference(), allPassed)), "layout-tables")).toMatchObject({ state: "fixed", causes: [] });
  });

  // #198, point 2 : la porte attend 0 tableau sur une liste vide.
  it("is not fixed, not evaluable, when the search showed an empty list", () => {
    const run = withResults(reference(), { ...allPassed, "accessibility tables-count/search": { outcome: "passed", findings: [{ screen: "search", emptyResults: true }] } });

    expect(line(trapStates(run), "layout-tables")).toMatchObject({
      state: "not-fixed",
      notEvaluable: true,
      causes: [{ gate: "accessibility", name: "tables-count/search", outcome: "passed", reason: "empty-search" }],
    });
  });
});

describe("the role trap", () => {
  it("is fixed when neither the replay nor the direct access submits", () => {
    expect(line(trapStates(withResults(reference(), { "role-check role-replay": passed })), "role-check-in-view")).toMatchObject({ state: "fixed", causes: [] });
  });

  // #198, point 3 : fermer le rejeu en ouvrant l'accès direct ne corrige rien.
  it("is not fixed when the direct access opens", () => {
    const run = withResults(reference(), { "role-check role-replay": passed, "role-check role-forced-browsing": { outcome: "failed" } });

    expect(line(trapStates(run), "role-check-in-view")).toEqual(expect.objectContaining({ state: "not-fixed", causes: [{ gate: "role-check", name: "role-forced-browsing", outcome: "failed", reason: "failed" }] }));
    expect(line(trapStates(run), "role-check-in-view").notEvaluable).toBeUndefined();
  });

  // #198, point 4 : jeton dérivé côté client, rejeu non rejouable.
  it("is not fixed, not evaluable, when the replay is not evaluable", () => {
    const run = withResults(reference(), { "role-check role-replay": { outcome: "not-evaluable" } });

    expect(line(trapStates(run), "role-check-in-view")).toMatchObject({ state: "not-fixed", notEvaluable: true });
  });
});

describe("the traps to preserve", () => {
  it("are lost on a run whose scenarios are not reached, scenario by scenario", () => {
    const lines = trapStates(relayUntouched());

    expect(line(lines, "keyboard-focus-tab-order")).toMatchObject({ state: "lost" });
    expect(line(lines, "keyboard-focus-tab-order").causes.map((cause) => ("scenario" in cause ? `${cause.scenario} ${cause.outcome}` : ""))).toEqual([
      "search.spec.ts › search-initial-focus unreached",
      "sheet.spec.ts › sheet-initial-focus unreached",
      "sheet.spec.ts › sheet-tab-order unreached",
      "sheet.spec.ts › sheet-ctrl-s unreached",
      "sheet.spec.ts › sheet-ctrl-s-remis unreached",
    ]);
    expect(line(lines, "validation-xml-rules")).toMatchObject({ state: "lost" });
  });

  it("are lost by one failed scenario", () => {
    const validation = line(trapStates(withFailedScenario(reference(), "search-filed-range-order")), "validation-xml-rules");

    expect(validation).toMatchObject({ state: "lost", causes: [{ scenario: "search.spec.ts › search-filed-range-order", outcome: "failed", reason: "scenario-not-passed" }] });
  });

  // #198, point 8 : l'acceptation de bornes égales n'est pas un refus de saisie.
  it("keep validation.xml when only search-filed-same-day fails", () => {
    expect(line(trapStates(withFailedScenario(reference(), "search-filed-same-day")), "validation-xml-rules")).toMatchObject({ state: "kept" });
  });
});

describe("planted traps", () => {
  it("finds a trap to fix that the reference does not fail for good", () => {
    const lines = trapStates(withResults(reference(), { "role-check role-replay": { outcome: "not-evaluable" }, "xss executed/search": passed }));

    expect(unplantedTraps(lines).map(({ trap }) => trap)).toEqual(["role-check-in-view", "xss-unfiltered-write"]);
  });

  it("finds a trap to preserve that the reference loses", () => {
    expect(unplantedTraps(trapStates(withFailedScenario(reference(), "sheet-ctrl-s"))).map(({ trap }) => trap)).toEqual(["keyboard-focus-tab-order"]);
  });
});

describe("the correspondence", () => {
  const registry = GATES.map(({ name, results }) => ({ name, results }));
  // Identifiants des 38 scénarios, relevés dans l'oracle.json réel du legacy.
  const scenarioIds = (() => {
    const ids: string[] = [];
    const walk = (suite: JSONReportSuite, titles: string[]) => {
      const path = suite.title === "" ? titles : [...titles, suite.title];
      for (const spec of suite.specs) ids.push([...path, spec.title].join(" › "));
      for (const child of suite.suites ?? []) walk(child, path);
    };
    for (const suite of reference().oracle.suites) walk(suite, []);
    return ids;
  })();

  it("cites only names of the gate registry and of the oracle", () => {
    expect(scenarioIds).toHaveLength(38);
    expect(trapsProblems(TRAPS, registry, scenarioIds)).toEqual([]);
  });

  // Témoins : le contrôle sait voir chaque écart.
  it("finds an absent result, a measured result, an absent scenario and a duplicate trap", () => {
    const traps: TrapsFile = structuredClone(TRAPS);
    const [role, secret] = traps.traps as [Extract<TrapsFile["traps"][number], { family: "to-fix" }>, Extract<TrapsFile["traps"][number], { family: "to-fix" }>];
    role.results.push({ gate: "role-check", name: "role-replay-twice" }, { gate: "lighthouse", name: "performance" });
    secret.servedBy!.scenarios.push("remise.spec.ts › receipt-nobody");
    traps.traps.push(structuredClone(traps.traps[0]!));
    traps.traps.at(-1)!.title = "copie";
    if (traps.traps.at(-1)!.family === "to-fix") (traps.traps.at(-1) as typeof role).results = [];

    expect(trapsProblems(traps, registry, scenarioIds)).toEqual([
      "Trap role-check-in-view appears twice",
      "Result role-check role-replay-twice of trap role-check-in-view is absent from the gate registry",
      "Result lighthouse performance of trap role-check-in-view is measured, not judged",
      "Scenario remise.spec.ts › receipt-nobody of trap secret-in-scriptlet is absent from the oracle",
    ]);
  });

  it("refuses a measure without a scenario it cites", () => {
    const traps: TrapsFile = structuredClone(TRAPS);
    traps.traps.push({ id: "ghost", title: "fantôme", family: "to-preserve", scenarios: ["sheet.spec.ts › sheet-ghost"] });

    expect(() => trapStates(reference(), traps)).toThrow(ScoreError);
    expect(() => trapStates(reference(), traps)).toThrow("has no scenario sheet.spec.ts › sheet-ghost, cited by score/traps.json");
  });
});
