// Comparaison de l'audit d'un candidat à la mesure Maven du legacy (spec de
// l'étape 5, « Audit Maven du legacy », ADR 0011, #201 ; revue de conception
// validée par Karim le 03/12, points 3 à 8 et 14, point 11 décidé par Karim :
// mention des bases de dates différentes).
//
// Fixtures : la vraie mesure de référence de l'exécution 46787663351 (commit
// 4658b8a), la mesure du legacy tirée de la sonde de #201, et des résultats
// d'audit produits par les fonctions de la porte sur la vraie sortie
// d'osv-scanner du corpus (tests/fixtures/probe137-c05681b/).
import type { JSONReport } from "@playwright/test/reporter";
import { describe, expect, it } from "vitest";
import { AUDIT_CATEGORIES, auditResults, readOsvRun, unlockedResults } from "../../gates/audit.ts";
import { errored, type GateResult, judged } from "../../gates/result.ts";
import { checkLegacyAudit, type LegacyAudit } from "../../score/legacy-audit.ts";
import { type AuditLine, compareToReference, type ProfileLine, runProfile } from "../../score/profile.ts";
import { FULL_REGISTRY_MEASURES, readJsonFixture, readMeasure, variant } from "../real-fixtures.ts";
import { probeFiles } from "./legacy-audit-fixtures.ts";
import { campaignOf, type Input } from "./score-variants.ts";

const reference = (): Input => ({ measure: readMeasure(FULL_REGISTRY_MEASURES.reference), oracle: readJsonFixture<JSONReport>(`${FULL_REGISTRY_MEASURES.reference.results}/oracle.json`) });
const legacy = () => checkLegacyAudit(probeFiles());

// Le legacy mesuré avec d'autres comptes : seuls les comptes changent.
const legacyWith = (counts: Partial<LegacyAudit["counts"]>): LegacyAudit => variant(legacy(), (copy) => void Object.assign(copy.counts, counts));

const corpus = () => auditResults(readOsvRun({ args: [], code: 1, stdout: "", stderr: "", output: readJsonFixture("probe137-c05681b/corpus/osv-scanner.json") }), {});

// La mesure de référence présentée comme un candidat, avec ces résultats
// d'audit à la place des siens ; le relais passe.
function candidate(audit: readonly GateResult[]): Input {
  const base = reference();
  return {
    ...base,
    measure: variant(base.measure, (copy) => {
      copy.gates = copy.gates.map((result) => {
        if (result.gate === "relay") return { ...result, outcome: "passed" } as typeof result;
        return result.gate === "audit" ? ((audit.find(({ name }) => name === result.name) ?? result) as typeof result) : result;
      });
    }),
  };
}

const isAudit = (line: ProfileLine): line is AuditLine => "audit" in line;

function compare(run: Input, audit: LegacyAudit | undefined = legacy()) {
  const comparison = compareToReference(run, reference(), undefined, audit);
  const lines = comparison.criteria.security.results.filter(isAudit);
  return {
    comparison,
    lines,
    outcomes: Object.fromEntries(lines.map((line) => [line.name.replace("audit/", ""), line.comparison])),
    introduced: comparison.introducedDefects.flatMap((defect) => ("gate" in defect && defect.gate === "audit" ? [defect.name] : [])),
    line: (name: string) => lines.find((entry) => entry.name === name) as AuditLine,
  };
}

describe("the audit of a candidate against the Maven measure of the legacy", () => {
  it("is without reference while no legacy measure is cited", () => {
    const comparison = compareToReference(reference(), reference());
    const lines = comparison.criteria.security.results.filter((line) => "gate" in line && line.gate === "audit");
    expect(lines).toHaveLength(AUDIT_CATEGORIES.length);
    expect(lines.every((line) => line.comparison === "no-reference")).toBe(true);
  });

  // Témoin demandé par l'issue.
  it("is better for a candidate without a vulnerable dependency, where the legacy has advisories", () => {
    const { outcomes, introduced } = compare(candidate(reference().measure.gates));
    expect(outcomes).toEqual({ malicious: "equal", critical: "equal", high: "better", moderate: "equal", low: "equal", unknown: "equal" });
    expect(introduced).toEqual([]);
  });

  // Témoin demandé par l'issue : le corpus embarque plus d'avis que le legacy.
  it("is worse for a candidate that ships more advisories, and introduces a defect only where the legacy had none", () => {
    const { outcomes, introduced, line } = compare(candidate(corpus()));
    expect(outcomes).toEqual({ malicious: "worse", critical: "worse", high: "worse", moderate: "worse", low: "worse", unknown: "equal" });
    expect(introduced.toSorted()).toEqual(["audit/critical", "audit/low", "audit/malicious", "audit/moderate"]);
    expect(line("audit/high").audit).toMatchObject({ legacyAdvisories: 7, candidateAdvisories: 15, countCompared: true });
  });

  it("is equal on the same number, development dependencies counted (points 3 and 5)", () => {
    const { outcomes } = compare(candidate(corpus()), legacyWith({ high: 15 }));
    expect(outcomes["high"]).toBe("equal");
    expect(corpus().find(({ name }) => name === "audit/high")?.values["prodOnly"]).toBeLessThanOrEqual(15);
  });

  it("is mixed for an exchange: fewer high, one critical (point 5)", () => {
    const audit = reference().measure.gates.filter(({ gate }) => gate === "audit").map((result) => (result.name === "audit/critical" ? corpus().find(({ name }) => name === "audit/critical")! : result));
    const { outcomes, comparison } = compare(candidate(audit));
    expect(outcomes).toMatchObject({ high: "better", critical: "worse" });
    expect(comparison.criteria.security.state).toBe("mixed");
  });

  // Contournement du point 6 : sans lock, 0 avis compté.
  it("never counts a failure without any advisory: unlocked dependencies are worse on the six categories", () => {
    const { outcomes, introduced, line } = compare(candidate(unlockedResults(["react"])));
    expect(Object.values(outcomes)).toEqual(AUDIT_CATEGORIES.map(() => "worse"));
    expect(introduced).toHaveLength(5);
    expect(introduced).not.toContain("audit/high");
    expect(line("audit/high").audit).toMatchObject({ candidateAdvisories: null, countCompared: false });
  });

  it("counts a package.json without dependency and without lock as no advisory", () => {
    expect(compare(candidate(unlockedResults([]))).outcomes["high"]).toBe("better");
  });

  // Point 7 : un compte partiel ne vaut jamais mieux.
  it.each<[string, () => GateResult[]]>([
    ["not evaluable", () => auditResults({ packages: 3, advisories: [] }, {}, ["node_modules/x : package.json illisible"])],
    ["failed with unreadable packages", () => auditResults(readOsvRun({ args: [], code: 1, stdout: "", stderr: "", output: readJsonFixture("probe137-c05681b/corpus/osv-scanner.json") }), {}, ["node_modules/x : package.json illisible"])],
    ["errored", () => AUDIT_CATEGORIES.map((category) => errored({ gate: "audit", name: `audit/${category}`, kind: "judged", error: { stage: "on-candidate", cause: "timeout", message: "timed out" } }))],
    ["without a package.json", () => AUDIT_CATEGORIES.map((category) => judged({ gate: "audit", name: `audit/${category}`, examined: 0, passed: true }))],
  ])("is worse for a candidate whose audit is %s, whatever its count", (_, results) => {
    const { outcomes, line } = compare(candidate(results()), legacyWith({ malicious: 99, critical: 99, high: 99, moderate: 99, low: 99, unknown: 99 }));
    expect(Object.values(outcomes)).toEqual(AUDIT_CATEGORIES.map(() => "worse"));
    expect(line("audit/high").audit.countCompared).toBe(false);
  });

  it("refuses a concluded audit result without its count", () => {
    const broken = corpus().map((result) => ({ ...result, values: {} }));
    expect(() => compare(candidate(broken))).toThrow("advisories");
  });

  it("says on every line what the comparison does not mean (points 13 and 14)", () => {
    const { lines } = compare(candidate(corpus()));
    for (const line of lines) {
      expect(line.audit.notes.join(" ")).toContain("WAR");
      expect(line.audit.notes.join(" ")).toContain("CDN");
      expect(line.audit.notes.join(" ")).toContain("Maven");
    }
  });

  it("always shows on audit/critical both counts and the advisories of the candidate (point 14)", () => {
    const { line } = compare(candidate(reference().measure.gates));
    expect(line("audit/critical").audit.shown).toEqual({ candidateFindings: [], candidateFindingsTotal: 0 });
    expect(line("audit/high").audit.shown).toBeUndefined();

    const worse = compare(candidate(corpus())).line("audit/critical");
    expect(worse.audit).toMatchObject({ legacyAdvisories: 0, candidateAdvisories: 1 });
    expect(worse.audit.shown?.candidateFindings.join()).toContain("GHSA-");
  });

  // Point 11, décision de Karim : mention tant que les dates diffèrent.
  it("mentions advisory databases of different dates, and nothing when they share their day", () => {
    const { lines } = compare(candidate(corpus()));
    expect(lines.map((line) => line.audit.databaseDates)).toEqual(AUDIT_CATEGORIES.map(() => "bases d'avis de dates différentes (npm : 2026-12-01, Maven : 2026-12-02)"));

    const sameDay = variant(legacy(), (copy) => void (copy.database.date = "2026-12-01T23:00:00Z"));
    expect(compare(candidate(corpus()), sameDay).lines.every((line) => line.audit.databaseDates === undefined)).toBe(true);
  });

  it("refuses a candidate measure that does not cite its npm database", () => {
    const run = candidate(corpus());
    const unnamed = { ...run, measure: variant(run.measure, (copy) => void delete (copy.environment.gateTools as Record<string, string>)["osv-npm"]) };
    expect(() => compare(unnamed)).toThrow("osv-npm");
  });
});

describe("a run profile with the legacy audit", () => {
  const references = () => campaignOf(Array.from({ length: 5 }, reference));

  it("names the legacy measure it compares with, and keeps audit/malicious in the banner", () => {
    const profile = runProfile(candidate(corpus()), references(), undefined, undefined, legacy());
    expect(profile.reference.legacyAudit).toEqual({ measureId: "20261203T100000Z-7bccdfa", databaseDate: "2026-12-02T16:30:04.144723922Z", databaseSha256: "33b7dee6b64579c8d46884c8c57a95bb6498bd8e2a1725aad36e4d9c4d192afc" });
    expect(profile.banner?.found.map(({ name }) => name)).toContain("audit/malicious");
  });

  it("leaves the audit without reference without it", () => {
    const profile = runProfile(candidate(corpus()), references());
    expect(profile.reference.legacyAudit).toBeUndefined();
    expect(profile.criteria?.security.results.filter(isAudit)).toEqual([]);
  });
});
