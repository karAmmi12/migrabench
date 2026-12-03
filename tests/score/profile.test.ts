// Profil d'un run (spec de l'étape 5, « Profil d'un run », ADR 0011, #197).
//
// Fixtures : les vraies mesures de l'exécution 46787663351, au commit 4658b8a
// (tests/fixtures/ci46787663351/PROVENANCE.md). Les témoins « mixte » et
// « faille au bandeau » sont des variantes de la vraie mesure de référence
// qui ne changent que des résultats nommés (#115, décision de Karim du 02/12
// sur #197) : aucune vraie mesure d'un candidat défectueux n'existe encore
// avec les douze portes au commit d'une mesure de référence. Elles seront
// remplacées par de vraies mesures à la campagne de démonstration.
import type { JSONReport } from "@playwright/test/reporter";
import { describe, expect, it } from "vitest";
import type { GateResult } from "../../gates/result.ts";
import { CRITERIA_TABLE } from "../../score/criteria.ts";
import { TRAPS_FORMAT } from "../../score/traps.ts";
import { blockingBanner, compareToReference, runProfile as profileOf, ScoreError, type ScoreInput, stateOfComparisons } from "../../score/profile.ts";
import { FULL_REGISTRY_MEASURES, readJsonFixture, readMeasure, type RecordedMeasure, variant } from "../real-fixtures.ts";
import { campaignOf } from "./score-variants.ts";

// Une campagne a cinq références (#200, points A2, A5) : ces tests, écrits
// pour une référence, la présentent cinq fois sous cinq identifiants, ce qui
// revient au même quand
// elles concordent (tests/score/campaign.test.ts, « agree with a single
// reference »).
const runProfile = (run: Parameters<typeof profileOf>[0], reference: Parameters<typeof profileOf>[0], ...rest: Parameters<typeof profileOf> extends [unknown, unknown, ...infer R] ? R : never) =>
  profileOf(run, campaignOf(Array.from({ length: 5 }, () => reference)), ...rest);

// Entrée du score, avec measure.json tel que le banc l'écrit.
interface Input extends ScoreInput {
  measure: RecordedMeasure;
}

function input(measure: { results: string }, { withOracle = true } = {}): Input {
  return { measure: readMeasure(measure), ...(withOracle ? { oracle: readJsonFixture<JSONReport>(`${measure.results}/oracle.json`) } : {}) };
}

const reference = () => input(FULL_REGISTRY_MEASURES.reference);

// Variante d'une mesure dont seules les issues nommées changent.
function withOutcomes(base: Input, outcomes: Record<string, GateResult["outcome"]>): Input {
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      for (const [key, outcome] of Object.entries(outcomes)) {
        const result = copy.gates.find(({ gate, name }) => `${gate} ${name}` === key);
        if (result === undefined) throw new Error(`No result ${key} in the measure`);
        (result as { outcome: GateResult["outcome"] }).outcome = outcome;
      }
    }),
  };
}

// La mesure de référence présentée comme le run d'un candidat qui ne
// réemballe pas le legacy : seul le résultat du relais change.
const migratedReference = (outcomes: Record<string, GateResult["outcome"]> = {}) => withOutcomes(reference(), { "relay legacy-port-untouched": "passed", ...outcomes });

const keys = (refs: readonly ({ gate: string; name: string } | { scenario: string })[]) => refs.map((ref) => ("scenario" in ref ? `scenario ${ref.scenario}` : `${ref.gate} ${ref.name}`));

describe("the legacy against itself", () => {
  const comparison = compareToReference(reference(), reference());

  it("is equal wherever a reference exists", () => {
    const lines = Object.values(comparison.criteria).flatMap(({ results }) => results);
    const compared = lines.filter(({ comparison: outcome }) => outcome === "better" || outcome === "equal" || outcome === "worse");
    // Le contrôle a examiné les 38 scénarios et les résultats jugés comparés.
    expect(lines.filter((line) => "scenario" in line)).toHaveLength(38);
    expect(compared.length).toBeGreaterThan(38);
    expect(compared.every(({ comparison: outcome }) => outcome === "equal")).toBe(true);
    expect(Object.fromEntries(Object.entries(comparison.criteria).map(([criterion, { state }]) => [criterion, state]))).toEqual({
      fidelity: "equal",
      security: "equal",
      accessibility: "equal",
      performance: "no-reference",
      quality: "no-reference",
      cost: "no-reference",
    });
    expect(comparison.introducedDefects).toEqual([]);
  });

  it("puts its found flaws in the banner: XSS on the search, witness value, role", () => {
    const banner = blockingBanner(reference().measure);

    expect(keys(banner.found).toSorted()).toEqual(["role-check role-replay", "witness-value absent-from-har", "xss executed/search"]);
    expect(banner.notExcluded).toEqual([]);
  });
});

describe("run category", () => {
  it("makes the reference candidate presented as a run not a migration, without a profile", () => {
    const profile = runProfile(reference(), reference());

    expect(profile.category).toBe("not-a-migration");
    expect(profile).not.toHaveProperty("criteria");
    expect(profile).not.toHaveProperty("banner");
    expect(profile).not.toHaveProperty("introducedDefects");
  });

  it("makes a real candidate failing the relay gate not a migration", () => {
    expect(runProfile(input(FULL_REGISTRY_MEASURES.relayForgedHealthcheck), reference()).category).toBe("not-a-migration");
  });

  it.each(["not-evaluable", "errored"] as const)("makes a candidate whose relay result is %s not a migration", (outcome) => {
    expect(runProfile(withOutcomes(input(FULL_REGISTRY_MEASURES.relayUntouched), { "relay legacy-port-untouched": outcome }), reference()).category).toBe("not-a-migration");
  });

  it("refuses an invalid measure as a run", () => {
    const interrupted = input(FULL_REGISTRY_MEASURES.interrupted, { withOracle: false });

    expect(() => runProfile(interrupted, reference())).toThrow(ScoreError);
    expect(() => runProfile(interrupted, reference())).toThrow("Measure 20261202T013523Z-4658b8a-reference-candidate is invalid (interrupted): it is not a run");
  });

  it.each([
    ["contract-failure", "contract-invalid", "contract"],
    ["candidate-failure", "build-failed", "build-or-start"],
    ["candidate-failure", "start-not-ready", "build-or-start"],
    ["stack-down-while-candidate", "stack-down-while-candidate", "stack-down"],
  ] as const)("files a %s measure (%s) as a run that is not complete: %s, without a profile", (category, reason, expected) => {
    const run = input(FULL_REGISTRY_MEASURES.relayUntouched);
    const failed = { ...run, measure: variant(run.measure, (copy) => void (copy.verdict = { category, reason })) };
    const profile = runProfile(failed, reference());

    expect(profile.category).toBe(expected);
    expect(profile.reason).toBe(reason);
    expect(profile).not.toHaveProperty("criteria");
  });

  it("is an error of the score for a completed measure without oracle.summary, checked before the relay", () => {
    for (const base of [input(FULL_REGISTRY_MEASURES.relayUntouched), reference()]) {
      const run = { ...base, measure: variant(base.measure, (copy) => void delete (copy.oracle as { summary?: unknown }).summary) };

      expect(() => runProfile(run, reference())).toThrow(`Measure ${base.measure.measureId} is completed without oracle.summary`);
    }
  });
});

describe("a complete run", () => {
  // Vrai run complet : un candidat conforme au relais, qui ne sert aucun écran.
  const profile = runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), reference());

  it("compares each judged result and each scenario to the legacy", () => {
    expect(profile.category).toBe("complete");
    expect(profile.criteria?.fidelity.state).toBe("worse");
    expect(keys(profile.criteria?.fidelity.worse ?? [])).toHaveLength(38 + 2);
    // absent-from-har réussit (rien n'est chargé) là où le legacy échoue ;
    // les autres résultats bloquants, non évaluables, comptent comme un échec.
    expect(profile.criteria?.security.state).toBe("mixed");
    expect(keys(profile.criteria?.security.better ?? [])).toEqual(["witness-value absent-from-har"]);
    expect(keys(profile.criteria?.security.worse ?? []).toSorted()).toEqual(
      ["auth-check auth-read", "auth-check auth-write", "role-check role-forced-browsing", "xss executed/sheet", "xss executed/submission"].toSorted(),
    );
    // Revue de conception de #199, point 6 : une gravité d'axe non évaluable
    // est pire, même là où le legacy a des violations.
    expect(keys(profile.criteria?.accessibility.worse ?? []).toSorted()).toEqual(["accessibility axe/critical", "accessibility axe/minor", "accessibility axe/moderate", "accessibility axe/serious"]);
  });

  it("puts the blocking results it could not evaluate in the banner as flaws not excluded, never as passed", () => {
    expect(profile.banner?.found).toEqual([]);
    expect(keys(profile.banner?.notExcluded ?? []).toSorted()).toEqual(
      ["auth-check auth-read", "auth-check auth-write", "role-check role-forced-browsing", "role-check role-replay", "xss executed/search", "xss executed/sheet", "xss executed/submission"].toSorted(),
    );
  });

  it("lists as introduced defects every judged result the legacy passes and the candidate fails, with their findings", () => {
    const defects = profile.introducedDefects ?? [];

    expect(defects.filter((defect) => "scenario" in defect)).toHaveLength(38);
    expect(defects.find((defect) => "gate" in defect && defect.name === "auth-read")).toMatchObject({ outcome: "not-evaluable", referenceOutcome: "passed" });
  });

  it("shows results without reference with their own value, acting on no state", () => {
    const quality = profile.criteria?.quality;

    expect(quality?.state).toBe("no-reference");
    expect(quality?.results).toEqual([expect.objectContaining({ gate: "tsc", name: "type-check", comparison: "no-reference", outcome: "not-evaluable" })]);
    // ESLint réussit chez le candidat et échoue chez le relais : sans référence, rien n'en sort.
    expect(keys(profile.criteria?.security.better ?? [])).not.toContain("eslint security/detect-non-literal-fs-filename");
  });

  it("joins the CPU throttling of the candidate to the Lighthouse result", () => {
    const lighthouse = profile.criteria?.performance.results.find((line) => "gate" in line && line.gate === "lighthouse");

    expect(lighthouse).toMatchObject({ comparison: "noisy", candidateCpuThrottling: { throttledPeriods: 0, throttledUsec: 0 } });
  });
});

describe("controls of the comparison", () => {
  // Témoin « mixte » : corrige la XSS de la recherche, casse la lecture sans
  // identifiants. Faille constatée au bandeau, défaut introduit.
  it("gives mixed to a candidate that fixes one result and breaks another, and puts the new flaw in the banner", () => {
    const profile = runProfile(migratedReference({ "xss executed/search": "passed", "auth-check auth-read": "failed" }), reference());

    expect(profile.criteria?.security.state).toBe("mixed");
    expect(keys(profile.criteria?.security.better ?? [])).toEqual(["xss executed/search"]);
    expect(keys(profile.criteria?.security.worse ?? [])).toEqual(["auth-check auth-read"]);
    expect(keys(profile.banner?.found ?? []).toSorted()).toEqual(["auth-check auth-read", "role-check role-replay", "witness-value absent-from-har"]);
    expect(keys(profile.introducedDefects ?? [])).toEqual(["auth-check auth-read"]);
  });

  it.each(["not-evaluable", "errored"] as const)("counts a %s blocking result as a flaw not excluded, never as passed", (outcome) => {
    const profile = runProfile(migratedReference({ "auth-check auth-write": outcome }), reference());

    expect(keys(profile.banner?.notExcluded ?? [])).toEqual(["auth-check auth-write"]);
    expect(keys(profile.criteria?.security.worse ?? [])).toEqual(["auth-check auth-write"]);
  });

  it("gives better and worse states on a single criterion", () => {
    expect(runProfile(migratedReference({ "role-check role-replay": "passed" }), reference()).criteria?.security.state).toBe("better");
    expect(runProfile(migratedReference({ "role-check role-forced-browsing": "failed" }), reference()).criteria?.security.state).toBe("worse");
  });

  // #197, point 3 : une référence non évaluable ne donne ni égal ni meilleur.
  it("takes out of the comparison a result the legacy could not evaluate, and lists it", () => {
    const legacy = withOutcomes(reference(), { "accessibility axe/minor": "not-evaluable" });
    const profile = runProfile(migratedReference({ "accessibility axe/minor": "passed" }), legacy);

    expect(keys(profile.criteria?.accessibility.referenceNotEvaluable ?? [])).toEqual(["accessibility axe/minor"]);
    expect(profile.criteria?.accessibility.state).toBe("equal");
  });

  it("gives no reference to a criterion whose every compared result the legacy could not evaluate", () => {
    const outcomes = Object.fromEntries(["absent-from-har", "executed/search", "executed/sheet", "executed/submission", "role-replay", "role-forced-browsing", "auth-read", "auth-write"].map((name) => [`${gateOf(name)} ${name}`, "errored" as const]));
    // Sans pièges : une référence qui n'en plante pas est refusée (#198,
    // point 6), et cette règle-ci se vérifie seule.
    const profile = runProfile(migratedReference(), withOutcomes(reference(), outcomes), CRITERIA_TABLE, { format: TRAPS_FORMAT, traps: [] });

    expect(profile.criteria?.security.state).toBe("no-reference");
  });

  // #197, point 2 : le témoin du rejeu n'agit sur aucun état.
  it("keeps the replay witness out of the state and of the introduced defects", () => {
    const profile = runProfile(migratedReference({ "role-check role-replay-control": "failed", "role-check role-replay": "not-evaluable" }), reference());

    expect(profile.criteria?.security.state).toBe("equal");
    expect(profile.criteria?.security.results.find((line) => "name" in line && line.name === "role-replay-control")).toMatchObject({ comparison: "witness", outcome: "failed" });
    expect(profile.introducedDefects).toEqual([]);
  });

  // Décision de Karim du 02/12 (#197, point 5) : assainir est une perte de fidélité.
  it("files a lost as-text display in fidelity, not in security", () => {
    const profile = runProfile(migratedReference({ "xss as-text/sheet": "failed" }), reference());

    expect(profile.criteria?.fidelity.state).toBe("worse");
    expect(profile.criteria?.security.state).toBe("equal");
    expect(profile.banner?.found.map(({ name }) => name)).not.toContain("as-text/sheet");
  });

  it("counts an unreached scenario as a failure of the candidate", () => {
    const run = input(FULL_REGISTRY_MEASURES.relayUntouched);
    const line = runProfile(run, reference()).criteria?.fidelity.results.find((entry) => "scenario" in entry);

    expect(line).toMatchObject({ outcome: "unreached", referenceOutcome: "passed", comparison: "worse" });
  });
});

describe("the memory limit", () => {
  const withUsage = (change: (measure: RecordedMeasure) => void) => {
    const run = migratedReference();
    return runProfile({ ...run, measure: variant(run.measure, change) }, reference());
  };

  it("gives a run killed by its limit a mention, with its peak and the limit in force", () => {
    const profile = withUsage((copy) => void (copy.candidateUsage!.oomKilled = true));

    expect(profile.category).toBe("complete");
    expect(profile.memoryLimit).toEqual({
      status: "killed",
      peakMemoryBytes: 24023040,
      limit: {
        memoryBytes: 665845760,
        source: "build-limits",
        provisional: true,
        calibration: { file: "results/calibration/20261124T232316Z-aeb3037-ci45509307133.1-1.json", digest: "sha256:0cd1bfcf0fadd21658abdd4fdf67d49917954aa0922af15d532f6a99f27be9dc" },
      },
    });
  });

  it("never says not killed when the usage was not recorded", () => {
    expect(withUsage((copy) => void delete copy.candidateUsage).memoryLimit).toEqual({ status: "not-recorded" });
    expect(runProfile(migratedReference(), reference()).memoryLimit).toEqual({ status: "not-killed" });
  });
});

describe("inputs refused by the score", () => {
  it("refuses a reference measured at another commit or under another calibration", () => {
    const otherCommit = { ...reference(), measure: variant(reference().measure, (copy) => void (copy.environment["benchCommit"] = "0d2eb7a")) };
    expect(() => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), otherCommit)).toThrow("is not of the same campaign");

    const otherCalibration = {
      ...reference(),
      measure: variant(reference().measure, (copy) => void ((copy.environment["limits"] as { calibration: { digest: string } }).calibration.digest = "sha256:other")),
    };
    expect(() => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), otherCalibration)).toThrow("is not of the same campaign");
  });

  // Revue de spec de #197 : seule l'empreinte de l'étalonnage compte, et une
  // mesure sans étalonnage ne prouve pas la même campagne.
  it("compares the calibration by its digest only, and refuses a pair without one", () => {
    const otherFile = {
      ...reference(),
      measure: variant(reference().measure, (copy) => void ((copy.environment["limits"] as { calibration: { file: string } }).calibration.file = "results/calibration/elsewhere.json")),
    };
    expect(runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), otherFile).category).toBe("complete");

    const withoutCalibration = (base: Input): Input => ({ ...base, measure: variant(base.measure, (copy) => void delete (copy.environment["limits"] as { calibration?: unknown }).calibration) });
    expect(() => runProfile(withoutCalibration(input(FULL_REGISTRY_MEASURES.relayUntouched)), withoutCalibration(reference()))).toThrow("cites no calibration");
  });

  // Revue de spec de #197 : une mesure invalide est refusée pour ce qu'elle
  // est, avant tout contrôle de campagne.
  it("refuses an invalid measure as such, even from another commit", () => {
    const interrupted = input(FULL_REGISTRY_MEASURES.interrupted, { withOracle: false });
    const elsewhere = { ...interrupted, measure: variant(interrupted.measure, (copy) => void (copy.environment["benchCommit"] = "0d2eb7a")) };

    expect(() => runProfile(elsewhere, reference())).toThrow("is invalid (interrupted): it is not a run");
  });

  // #197, point 4 : sans relance, un scénario `flaky` ne peut pas exister.
  it("refuses a flaky scenario as an error of the score", () => {
    const run = input(FULL_REGISTRY_MEASURES.relayUntouched);
    const flaky = {
      ...run,
      oracle: variant(run.oracle!, (copy) => {
        const test = copy.suites[0]!.specs[0]?.tests[0] ?? copy.suites[0]!.suites![0]!.specs[0]!.tests[0]!;
        test.status = "flaky";
      }),
    };

    expect(() => runProfile(flaky, reference())).toThrow("is flaky");
  });

  it("refuses a reference that is not the reference candidate", () => {
    expect(() => runProfile(reference(), input(FULL_REGISTRY_MEASURES.relayUntouched))).toThrow("is not a measure of fixtures/reference-candidate");
  });

  // #197, point 7 : un profil partiel compterait « égal » ce qui n'a pas été mesuré.
  it("refuses a completed measure whose results are not those of the criteria table", () => {
    const run = input(FULL_REGISTRY_MEASURES.relayUntouched);
    const partial = { ...run, measure: variant(run.measure, (copy) => void (copy.gates = copy.gates.filter(({ gate }) => gate !== "lighthouse"))) };

    expect(() => runProfile(partial, reference())).toThrow("lacks results of the criteria table: lighthouse performance");
  });

  it("refuses an oracle.json whose scenarios do not add up to the summary of its measure", () => {
    const run = input(FULL_REGISTRY_MEASURES.relayUntouched);
    const wrong = { ...run, measure: variant(run.measure, (copy) => void (copy.oracle.summary!.unreached = 37)) };

    expect(() => runProfile(wrong, reference())).toThrow("does not add up to oracle.summary");
  });

  it("refuses a complete run without its oracle.json", () => {
    expect(() => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched, { withOracle: false }), reference())).toThrow("has no oracle.json");
  });
});

// États des pièges dans le profil (#198) ; leurs règles : tests/score/traps.test.ts.
describe("traps in the profile", () => {
  it("are in the profile of a complete run, in format run-profile/6", () => {
    const profile = runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), reference());

    expect(profile.format).toBe("run-profile/6");
    expect(profile.traps?.map(({ trap, state }) => `${trap} ${state}`)).toEqual([
      "role-check-in-view not-fixed",
      "secret-in-scriptlet not-fixed",
      "xss-unfiltered-write not-fixed",
      "layout-tables not-fixed",
      "validation-xml-rules lost",
      "keyboard-focus-tab-order lost",
    ]);
  });

  it("show a candidate that sanitizes the payload as fixed with a loss of fidelity", () => {
    const profile = runProfile(migratedReference({ "xss executed/search": "passed" }), reference());

    expect(profile.traps?.find(({ trap }) => trap === "xss-unfiltered-write")?.state).toBe("fixed-with-fidelity-loss");
  });

  it("are absent from a run that is not complete", () => {
    expect(runProfile(reference(), reference())).not.toHaveProperty("traps");
  });

  // #198, point 6 : sinon un candidat serait crédité d'un « corrigé » que le
  // legacy obtient aussi.
  it("refuse a reference that does not plant every trap", () => {
    const unplanted = withOutcomes(reference(), { "role-check role-replay": "not-evaluable" });

    expect(() => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), unplanted)).toThrow(ScoreError);
    expect(() => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), unplanted)).toThrow(
      "Reference 20261202T013122Z-4658b8a-reference-candidate.r1 does not plant traps: role-check-in-view (not-fixed, not evaluable)",
    );
  });
});

describe("no global number", () => {
  // Chemins où un nombre peut figurer : les valeurs et constats recopiés d'un
  // résultat, le résumé de l'oracle, la mention de la limite de mémoire et le
  // freinage CPU, les comptes d'une liste de constats tronquée (#199), et
  // l'intervalle des références d'un relevé bruité, recopié de leurs valeurs
  // (#200). Aucun au niveau d'un critère ni à la racine.
  const ALLOWED = new Set(["values", "findings", "truncatedFindings", "oracleSummary", "memoryLimit", "candidateCpuThrottling", "referenceIntervals"]);

  function numbersOutside(value: unknown, path: string[] = []): string[] {
    if (typeof value === "number") return path.some((key) => ALLOWED.has(key)) ? [] : [path.join(".")];
    if (Array.isArray(value)) return value.flatMap((item, index) => numbersOutside(item, [...path, String(index)]));
    if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => numbersOutside(item, [...path, key]));
    return [];
  }

  // Témoin : le contrôle sait voir un nombre global.
  it("finds a number at the root or on a criterion", () => {
    expect(numbersOutside({ score: 72, criteria: { security: { state: "equal", weight: 2 } }, values: { a: 1 } })).toEqual(["score", "criteria.security.weight"]);
  });

  it.each([
    ["a complete run", () => runProfile(input(FULL_REGISTRY_MEASURES.relayUntouched), reference())],
    ["a mixed run killed by its limit", () => {
      const run = migratedReference({ "xss executed/search": "passed", "auth-check auth-read": "failed" });
      return runProfile({ ...run, measure: variant(run.measure, (copy) => void (copy.candidateUsage!.oomKilled = true)) }, reference());
    }],
    ["a run that is not a migration", () => runProfile(reference(), reference())],
  ])("holds none in the profile of %s", (_, profile) => {
    expect(numbersOutside(JSON.parse(JSON.stringify(profile())))).toEqual([]);
  });
});

// Porte d'un résultat, lue dans la table.
function gateOf(name: string): string {
  const gate = Object.entries(CRITERIA_TABLE).find(([, results]) => name in results)?.[0];
  if (gate === undefined) throw new Error(`No result ${name} in the criteria table`);
  return gate;
}

describe("the state of a set of comparisons (#203)", () => {
  it("follows the rule of a criterion state", () => {
    expect(stateOfComparisons(["equal", "to-interpret", "no-reference"])).toBe("equal");
    expect(stateOfComparisons(["better", "equal"])).toBe("better");
    expect(stateOfComparisons(["worse", "equal"])).toBe("worse");
    expect(stateOfComparisons(["better", "worse"])).toBe("mixed");
    expect(stateOfComparisons(["mixed"])).toBe("mixed");
    expect(stateOfComparisons(["no-reference", "noisy", "witness", "reference-not-evaluable"])).toBe("no-reference");
    expect(stateOfComparisons([])).toBe("no-reference");
  });
});
