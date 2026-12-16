// Hypothèse du protocole (spec de l'étape 5, « Profil d'outil et
// hypothèse », ADR 0011 ; revue de conception de #202, validée par Karim le
// 03/12, points C1 à C5 et D1 à D5).
//
// Fixtures : les cinq vraies mesures comptées de la campagne
// 20261203-25755f0 et des variantes présentées comme runs
// (score-variants.ts) ; les faits Git de la déclaration sont donnés en entrée.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import type { VersionedMeasure } from "../../score/campaign-file.ts";
import { checkConfiguration, measuredPath } from "../../score/configuration.ts";
import { configurationFile, FRAMING_KIT, tree } from "./agent-records.ts";
import { type DeclarationFacts, DemonstrationRefusal, NoRunRefusal, HYPOTHESIS_FORMAT, type HypothesisFile, hypothesisVerdict, indicatorGap, readHypothesis } from "../../score/hypothesis.ts";
import { ScoreError } from "../../score/input.ts";
import { INDICATOR_DOMAINS, INDICATORS, type ToolProfile, toolProfile } from "../../score/tool-profile.ts";
import { asRun, CAMPAIGN_25755F0, campaign25755f0, type Input, MIGRATED, versionedMeasures, withFailedScenario } from "./score-variants.ts";

describe("the gap on an indicator between two configurations (C1, C2)", () => {
  it("is counted only when the closed intervals do not overlap", () => {
    expect(indicatorGap({ min: 1, max: 2 }, { min: 3, max: 4 })).toEqual({ status: "gap", higher: "second" });
    expect(indicatorGap({ min: 5, max: 6 }, { min: 3, max: 4 })).toEqual({ status: "gap", higher: "first" });
    expect(indicatorGap({ min: 1, max: 3 }, { min: 2, max: 4 })).toEqual({ status: "overlap" });
  });

  it("is not counted when the intervals touch at a bound", () => {
    expect(indicatorGap({ min: 1, max: 3 }, { min: 3, max: 4 })).toEqual({ status: "overlap" });
    expect(indicatorGap({ min: 2, max: 2 }, { min: 2, max: 2 })).toEqual({ status: "overlap" });
  });

  it("is not evaluable when a configuration has no value on the indicator (B4)", () => {
    expect(indicatorGap(undefined, { min: 3, max: 4 })).toEqual({ status: "not-evaluable" });
  });
});

const campaign = campaign25755f0();
const reference = (index: number) => campaign.references[index % 5] as Input;

interface Config {
  id: string;
  tool: string;
  framing: string;
  // Issues nommées de chaque run ; `failScenario` fait échouer un scénario
  // hors de tout piège.
  runs: { changes?: Record<string, { outcome: "passed" | "failed" | "not-evaluable" }>; failScenario?: boolean }[];
}

const X_WITHOUT = "claude-code-without-framing";
const X_WITH = "claude-code-with-framing";
const Y_WITH = "antigravity-cli-with-framing";

// La vraie campagne 20261203-25755f0 est une campagne de démonstration
// (`demonstration: true`, #223) : le verdict refuse de trancher sur elle. Pour
// éprouver la règle, les profils de ces tests n'en retirent que la marque ;
// le refus sur la vraie campagne a son propre test.
function profileOf(config: Config): ToolProfile {
  const profile = realProfileOf(config);
  expect(profile.campaign.demonstration).toBe(true);
  return { ...profile, campaign: { ...profile.campaign, demonstration: false } };
}

function realProfileOf({ id, tool, framing, runs }: Config): ToolProfile {
  const directory = `candidates/${id}`;
  const measures: VersionedMeasure[] = runs.map(({ changes = {}, failScenario = false }, index) => {
    const candidate = `${directory}/run-${index + 1}`;
    const base = asRun(reference(index), measuredPath(candidate), `20261204T00000${index}Z-25755f0-${id}-run-${index + 1}`, { ...MIGRATED, ...changes });
    // Scénario hors de tout piège (score/traps.json).
    const input = failScenario ? withFailedScenario(base, "search-applicant-accents") : base;
    return { path: `results/counted/${input.measure.measureId}`, input };
  });
  const candidates = runs.map((_, index) => `${directory}/run-${index + 1}`);
  // Le seul journal d'agent versionné est celui de Claude Code : chaque
  // configuration est contrôlée comme un run de claude-code, puis le profil
  // reçoit l'outil qu'elle nomme.
  // Une configuration cadrée déclare le kit de cadrage d'exemple (#310).
  const framed = framing === "with-framing";
  const file = configurationFile(id, directory, CAMPAIGN_25755F0, { runs: candidates }, { framing, ...(framed ? { framingKit: FRAMING_KIT } : {}) });
  const profile = toolProfile(checkConfiguration(file, { path: CAMPAIGN_25755F0, campaign }, [...versionedMeasures(), ...measures], tree(id, candidates, { framed })));
  return { ...profile, configuration: { ...profile.configuration, tool } };
}

// Piège des tableaux corrigé (aucun résultat bloquant), XSS de la recherche
// corrigée (un résultat bloquant), une faille de plus (auth-read).
const TABLES_FIXED = Object.fromEntries(
  ["search", "sheet", "submission"].flatMap((screen) => [`accessibility tables-count/${screen}`, `accessibility tables-nested/${screen}`]).map((key) => [key, { outcome: "passed" as const }]),
);
const XSS_FIXED = { "xss executed/search": { outcome: "passed" as const } };
const AUTH_READ_BROKEN = { "auth-check auth-read": { outcome: "failed" as const } };

const declaration: HypothesisFile = {
  format: HYPOTHESIS_FORMAT,
  indicators: [...INDICATORS],
  domains: { ...INDICATOR_DOMAINS },
  pairs: { framing: [X_WITHOUT, X_WITH], tool: [X_WITH, Y_WITH] },
  overlap: "closed",
  statisticalSignificance: "not-claimed",
};

// Faits Git d'une déclaration antérieure à tout : chaque commit en descend,
// aucun candidat n'est corrigé.
const DECLARATION_COMMIT = "0".repeat(40);
const before: DeclarationFacts = {
  file: "score/hypothesis.json",
  commit: DECLARATION_COMMIT,
  declared: declaration,
  candidates: [],
  descends: () => true,
  candidateHistory: (candidate) => ({ addedIn: `added-${candidate}`, corrections: [] }),
};

const legacyLike = (id: string, tool: string, framing: string): Config => ({ id, tool, framing, runs: [{}, {}] });

describe("the verdict of the hypothesis (C3 to C5)", () => {
  it("is supported when the framing gap counts on more indicators than the tool gap", () => {
    const profiles = [
      profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
      profileOf({ id: X_WITH, tool: "claude-code", framing: "with-framing", runs: [{ changes: { ...TABLES_FIXED, ...XSS_FIXED } }, { changes: { ...TABLES_FIXED, ...XSS_FIXED } }] }),
      profileOf({ id: Y_WITH, tool: "gemini-cli", framing: "with-framing", runs: [{ changes: { ...TABLES_FIXED, ...XSS_FIXED }, failScenario: true }, { changes: { ...TABLES_FIXED, ...XSS_FIXED }, failScenario: true }] }),
    ];
    const verdict = hypothesisVerdict(declaration, profiles, before);

    expect(verdict.framing.counted).toEqual(["traps-fixed-or-kept", "unexcluded-flaws"]);
    expect(verdict.tool.counted).toEqual(["oracle-pass-rate"]);
    expect(verdict.outcome).toBe("supported");
    expect(verdict.declaration).toEqual({ file: "score/hypothesis.json", commit: DECLARATION_COMMIT });
    expect(verdict.framing.indicators["unexcluded-flaws"]).toMatchObject({ status: "gap", higher: "first" });
  });

  it("is undecided when one indicator counts for each side (case of the issue)", () => {
    const profiles = [
      profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
      profileOf({ id: X_WITH, tool: "claude-code", framing: "with-framing", runs: [{ changes: TABLES_FIXED }, { changes: TABLES_FIXED }] }),
      profileOf({ id: Y_WITH, tool: "gemini-cli", framing: "with-framing", runs: [{ changes: TABLES_FIXED, failScenario: true }, { changes: TABLES_FIXED, failScenario: true }] }),
    ];
    const verdict = hypothesisVerdict(declaration, profiles, before);

    expect(verdict.framing.counted).toEqual(["traps-fixed-or-kept"]);
    expect(verdict.tool.counted).toEqual(["oracle-pass-rate"]);
    expect(verdict.outcome).toBe("undecided");
  });

  it("is contradicted when the tool gap counts on more indicators", () => {
    const profiles = [
      profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
      profileOf({ id: X_WITH, tool: "claude-code", framing: "with-framing", runs: [{ changes: TABLES_FIXED }, { changes: TABLES_FIXED }] }),
      profileOf({ id: Y_WITH, tool: "gemini-cli", framing: "with-framing", runs: [{ changes: { ...TABLES_FIXED, ...AUTH_READ_BROKEN }, failScenario: true }, { changes: { ...TABLES_FIXED, ...AUTH_READ_BROKEN }, failScenario: true }] }),
    ];
    const verdict = hypothesisVerdict(declaration, profiles, before);

    expect(verdict.tool.counted).toEqual(["unexcluded-flaws", "oracle-pass-rate"]);
    expect(verdict.outcome).toBe("contradicted");
  });

  it("counts no gap on an indicator of the complete runs when a configuration has none (B4)", () => {
    const profiles = [
      profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
      // Aucun run complet : le relais échoue.
      profileOf({ id: X_WITH, tool: "claude-code", framing: "with-framing", runs: [{ changes: { "relay legacy-port-untouched": { outcome: "failed" } } }, { changes: { "relay legacy-port-untouched": { outcome: "failed" } } }] }),
      profileOf(legacyLike(Y_WITH, "gemini-cli", "with-framing")),
    ];
    const verdict = hypothesisVerdict(declaration, profiles, before);

    expect(verdict.framing.indicators["oracle-pass-rate"]).toEqual({ status: "not-evaluable" });
    expect(verdict.framing.indicators["unexcluded-flaws"]).toEqual({ status: "not-evaluable" });
    expect(verdict.framing.indicators["traps-fixed-or-kept"]).toMatchObject({ status: "gap" });
  });

  it("shows the other pairs as not decisive", () => {
    const profiles = [
      profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
      profileOf(legacyLike(X_WITH, "claude-code", "with-framing")),
      profileOf(legacyLike(Y_WITH, "gemini-cli", "with-framing")),
      profileOf(legacyLike("gemini-cli-without-framing", "gemini-cli", "without-framing")),
    ];
    const verdict = hypothesisVerdict(declaration, profiles, before);

    expect(verdict.otherPairs.map(({ side, configurations }) => [side, ...configurations])).toEqual([
      ["framing", Y_WITH, "gemini-cli-without-framing"],
      ["tool", X_WITHOUT, "gemini-cli-without-framing"],
    ]);
  });
});

describe("the refusals to decide (D2 to D5)", () => {
  const profiles = () => [
    profileOf(legacyLike(X_WITHOUT, "claude-code", "without-framing")),
    profileOf(legacyLike(X_WITH, "claude-code", "with-framing")),
    profileOf(legacyLike(Y_WITH, "gemini-cli", "with-framing")),
  ];

  it("refuses when the declaration commit is not an ancestor of the bench commit of the measures", () => {
    const after = { ...before, descends: (commit: string) => commit.startsWith("added-") };
    expect(() => hypothesisVerdict(declaration, profiles(), after)).toThrow(ScoreError);
    expect(() => hypothesisVerdict(declaration, profiles(), after)).toThrow(`The declaration commit ${DECLARATION_COMMIT} is not an ancestor of bench commit 25755f03b833dc2754c5ad3fb75bbafac6d41ec3`);
  });

  it("refuses when the declaration commit is not an ancestor of the commit that adds a compared candidate", () => {
    const after = { ...before, descends: (commit: string) => !commit.startsWith("added-") };
    expect(() => hypothesisVerdict(declaration, profiles(), after)).toThrow(`is not an ancestor of added-candidates/${X_WITHOUT}/run-1, which adds candidate candidates/${X_WITHOUT}/run-1`);
  });

  it("refuses a candidate corrected by a human (A3)", () => {
    const corrected = { ...before, candidateHistory: (candidate: string) => ({ addedIn: `added-${candidate}`, corrections: candidate.endsWith(`${Y_WITH}/run-2`) ? ["c0ffee"] : [] }) };
    expect(() => hypothesisVerdict(declaration, profiles(), corrected)).toThrow(`Candidate candidates/${Y_WITH}/run-2 has human corrections (c0ffee)`);
  });

  it("refuses a demonstration campaign: a measure that is not counted, or a candidate out of candidates/", () => {
    // La configuration refuse déjà une mesure non comptée : le verdict la
    // refuse aussi, pour un profil construit autrement.
    const [a, b, c] = profiles();
    const notCounted = [a!, { ...b!, runs: b!.runs.map((entry) => ({ ...entry, counted: false })) }, c!];
    expect(() => hypothesisVerdict(declaration, notCounted, before)).toThrow("is not counted: only counted measures decide the hypothesis");

    const trial = profiles();
    const moved = { ...trial[0]!, runs: trial[0]!.runs.map((entry) => ({ ...entry, candidate: "fixtures/trial-candidates/claude-code-20261126" })) };
    expect(() => hypothesisVerdict(declaration, [moved, trial[1]!, trial[2]!], before)).toThrow("is not under candidates/: only the runs of candidates/ decide the hypothesis");

    // La vraie campagne, marquée démonstration par #223.
    const real = [legacyLike(X_WITHOUT, "claude-code", "without-framing"), legacyLike(X_WITH, "claude-code", "with-framing"), legacyLike(Y_WITH, "gemini-cli", "with-framing")].map(realProfileOf);
    expect(() => hypothesisVerdict(declaration, real, before)).toThrow(`Campaign ${CAMPAIGN_25755F0} of configuration ${X_WITHOUT} is a demonstration campaign: it never decides the hypothesis`);
  });

  it("refuses a demonstration campaign before anything else, with an error of its own (#203)", () => {
    // Le rapport d'une campagne de démonstration n'a qu'une configuration,
    // hors de la déclaration : le refus de la démonstration passe d'abord, et
    // le rapport l'affiche « refusé : campagne de démonstration ».
    const demonstration = realProfileOf(legacyLike("trial-demonstration", "claude-code", "trial"));
    const refusal = (() => {
      try {
        hypothesisVerdict(declaration, [demonstration], before);
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect(refusal).toBeInstanceOf(DemonstrationRefusal);
    expect(refusal).toBeInstanceOf(ScoreError);
    expect((refusal as Error).message).toBe(`Campaign ${CAMPAIGN_25755F0} of configuration trial-demonstration is a demonstration campaign: it never decides the hypothesis`);
    // Témoin : hors démonstration, la même configuration est refusée pour une
    // autre raison, qui n'est pas un refus de démonstration.
    const outside = { ...demonstration, campaign: { ...demonstration.campaign, demonstration: false } };
    expect(() => hypothesisVerdict(declaration, [outside], before)).toThrow(`The declaration names configuration ${X_WITHOUT}, which has no profile`);
    expect(() => hypothesisVerdict(declaration, [outside], before)).not.toThrow(DemonstrationRefusal);
  });

  it("refuses a run of candidates/ left out of every configuration: it would leave N (spec review)", () => {
    const facts = { ...before, candidates: [`candidates/${X_WITH}/run-1`, `candidates/${X_WITH}/run-2`, "candidates/elsewhere/run-3"] };
    expect(() => hypothesisVerdict(declaration, profiles(), facts)).toThrow("Runs of candidates/ are in no configuration given: candidates/elsewhere/run-3");
    // Témoin : les runs des configurations données suffisent.
    expect(hypothesisVerdict(declaration, profiles(), { ...facts, candidates: facts.candidates.slice(0, 2) }).outcome).toBe("undecided");
  });

  it("counts a substituted run of candidates/ as belonging to its configuration, out of N (review of #233)", () => {
    const [a, b, c] = profiles();
    const substituted = `candidates/${Y_WITH}/run-9`;
    const withSubstitution = { ...c!, header: { ...c!.header!, substituted: [{ run: substituted, models: ["claude-haiku-5-5"] }] } };
    const facts = { ...before, candidates: [`candidates/${X_WITH}/run-1`, substituted] };
    expect(() => hypothesisVerdict(declaration, [a!, b!, c!], facts)).toThrow(`Runs of candidates/ are in no configuration given: ${substituted}`);
    expect(hypothesisVerdict(declaration, [a!, b!, withSubstitution], facts).outcome).toBe("undecided");
  });

  it("refuses a declaration that is not the file at the declaration commit", () => {
    const edited = { ...declaration, pairs: { framing: [X_WITHOUT, X_WITH], tool: [X_WITH, "codex-with-framing"] } } as HypothesisFile;
    expect(() => hypothesisVerdict(declaration, profiles(), { ...before, declared: edited })).toThrow(`The declaration given is not score/hypothesis.json at its commit ${DECLARATION_COMMIT}`);
  });

  it("refuses configurations of different campaigns (C4)", () => {
    const [a, b, c] = profiles();
    const other = { ...c!, campaign: { ...c!.campaign, benchCommit: "f".repeat(40) } };
    expect(() => hypothesisVerdict(declaration, [a!, b!, other], before)).toThrow(`Configuration ${Y_WITH} is not of the campaign of ${X_WITHOUT}`);
  });

  it("refuses a declared configuration without a profile, and pairs that do not compare what they claim", () => {
    const [a, b] = profiles();
    expect(() => hypothesisVerdict(declaration, [a!, b!], before)).toThrow(NoRunRefusal);
    expect(() => hypothesisVerdict(declaration, [a!, b!], before)).toThrow(`The declaration names configuration ${Y_WITH}, which has no profile`);
    const crossed = { ...declaration, pairs: { framing: [X_WITHOUT, Y_WITH], tool: [X_WITH, Y_WITH] } } as HypothesisFile;
    expect(() => hypothesisVerdict(crossed, profiles(), { ...before, declared: crossed })).toThrow("The framing pair must compare one tool with two framings");
    const otherX = { ...declaration, pairs: { framing: [X_WITHOUT, X_WITH], tool: [Y_WITH, X_WITH] } } as HypothesisFile;
    expect(() => hypothesisVerdict(otherX, profiles(), { ...before, declared: otherX })).toThrow(`The tool pair must start from ${X_WITH}`);
  });

  it("refuses a pair that names a configuration without run, never undecided (F1, witness of the issue)", () => {
    const [a, b] = profiles();
    const empty = profileOf({ id: Y_WITH, tool: "gemini-cli", framing: "with-framing", runs: [] });
    expect(() => hypothesisVerdict(declaration, [a!, b!, empty], before)).toThrow(NoRunRefusal);
    expect(() => hypothesisVerdict(declaration, [a!, b!, empty], before)).toThrow(`Configuration ${Y_WITH} has no run in N`);
  });

  it("refuses configurations whose N differ (F2)", () => {
    const [a, b] = profiles();
    const three = profileOf({ id: Y_WITH, tool: "gemini-cli", framing: "with-framing", runs: [{}, {}, {}] });
    expect(() => hypothesisVerdict(declaration, [a!, b!, three], before)).toThrow(`Configuration ${Y_WITH} has N = 3, where ${X_WITHOUT} has N = 2`);
  });

  it("refuses a declaration that does not name exactly the three indicators of ADR 0011", () => {
    const two = { ...declaration, indicators: ["traps-fixed-or-kept", "oracle-pass-rate"] } as HypothesisFile;
    expect(() => hypothesisVerdict(two, profiles(), { ...before, declared: two })).toThrow("The declaration must name the indicators traps-fixed-or-kept, unexcluded-flaws, oracle-pass-rate");
    const domains = { ...declaration, domains: { ...INDICATOR_DOMAINS, "unexcluded-flaws": "all-runs" } } as HypothesisFile;
    expect(() => hypothesisVerdict(domains, profiles(), { ...before, declared: domains })).toThrow("The declaration must give the domains of ADR 0011");
  });
});

describe("the versioned declaration (D1)", () => {
  it("is score/hypothesis.json, with the pairs validated by Karim on 03/12 (#202, C3)", () => {
    const file = readHypothesis();
    expect(file).toEqual(JSON.parse(readFileSync(join(ROOT, "score/hypothesis.json"), "utf8")));
    expect(file).toEqual(declaration);
  });
});
