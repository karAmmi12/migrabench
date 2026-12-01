// Porte d'audit des dépendances (#137) : lecture des vraies sorties
// d'osv-scanner 2.7.1 hors ligne (tests/fixtures/probe137-c05681b/).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUDIT_CATEGORIES, auditGate, auditResults, cvssRating, declaredDependencies, OSV_DB, type OsvRun, prepareAudit, readOsvRun, unlockedResults } from "../../gates/audit.ts";
import type { GateContext } from "../../gates/context.ts";
import { ToolMissing } from "../../gates/tool-missing.ts";
import { readFixture, readJsonFixture } from "../real-fixtures.ts";

const PROBE = "probe137-c05681b";

// Exécution de la sonde, rebâtie de ses copies : code, stderr et sortie JSON.
function probeRun(name: "trial" | "corpus" | "reference"): OsvRun {
  const code = Number(readFixture(`${PROBE}/${name}/code.txt`).trim());
  const output = name === "reference" ? null : readJsonFixture(`${PROBE}/${name}/osv-scanner.json`);
  return { args: [], code, stdout: "", stderr: readFixture(`${PROBE}/${name}/stderr.txt`), output };
}

const RAW = { "gates/audit/run.json": "sha256:0" };

describe("cvssRating, the rating osv-scanner 2.7.1 gives a score (CalculateRating)", () => {
  it("follows the CVSS 3.0 table, and has no rating for none or an unreadable score", () => {
    expect(["9.0", "10.0", "8.9", "7.0", "6.9", "4.0", "3.9", "0.1", "0.0", "", "N/A"].map(cvssRating)).toEqual([
      "critical",
      "critical",
      "high",
      "high",
      "moderate",
      "moderate",
      "low",
      "low",
      "unknown",
      "unknown",
      "unknown",
    ]);
  });
});

describe("readOsvRun", () => {
  it("reads the trial candidate: 210 packages, no advisory", () => {
    expect(readOsvRun(probeRun("trial"))).toEqual({ packages: 210, advisories: [] });
  });

  it("reads a lock without dependency (the reference candidate, code 128) as zero packages", () => {
    expect(readOsvRun(probeRun("reference"))).toEqual({ packages: 0, advisories: [] });
  });

  it("refuses any other stop of osv-scanner", () => {
    const run = { ...probeRun("reference"), stderr: "extraction failed on specified lockfile\n", code: 127 };
    expect(() => readOsvRun(run)).toThrow(/osv-scanner stopped with code 127/);
    expect(() => readOsvRun({ ...probeRun("corpus"), output: null })).toThrow(/no JSON output/);
  });

  it("takes the severity from database_specific.severity, and puts a malicious package apart", () => {
    const { packages, advisories } = readOsvRun(probeRun("corpus"));
    expect(packages).toBe(6);
    expect(advisories).toHaveLength(38);
    expect(advisories.find((advisory) => advisory.id === "GHSA-xvch-5gv4-984h")).toEqual({
      id: "GHSA-xvch-5gv4-984h",
      ids: ["GHSA-xvch-5gv4-984h"],
      package: "minimist@1.2.5",
      dev: false,
      severity: "critical",
      source: "database_specific.severity CRITICAL",
      score: "9.8",
    });
    // GitHub dit MODERATE, le vecteur CVSS v3 donnerait 7.5 (high).
    expect(advisories.find((advisory) => advisory.id === "GHSA-62hf-57xw-28j9")).toMatchObject({ package: "axios@0.21.0", dev: true, severity: "moderate" });
    // Groupe EEF + GHSA : la gravité du GHSA du groupe.
    expect(advisories.find((advisory) => advisory.id === "EEF-CVE-2026-56812")).toMatchObject({ ids: ["EEF-CVE-2026-56812", "GHSA-63mc-hw7g-86rr"], severity: "moderate", source: "database_specific.severity MODERATE" });
    // Paquet malveillant (avis MAL-) : à part, jamais `unknown` (décision de Karim du 01/12).
    expect(advisories.find((advisory) => advisory.id === "MAL-2022-1153")).toEqual({ id: "MAL-2022-1153", ids: ["MAL-2022-1153"], package: "atez@1.0.0", dev: false, severity: "malicious", source: "paquet malveillant" });
  });

  it("falls back on the CVSS score of the group when no advisory of the group has database_specific.severity", () => {
    const run = probeRun("corpus");
    // Seul changement de la copie : la gravité GitHub du GHSA groupé avec l'avis EEF.
    const output = run.output as { results: { packages: { package: { name: string }; vulnerabilities: { id: string; database_specific?: Record<string, unknown> }[] }[] }[] };
    const phoenix = output.results[0]?.packages.find((entry) => entry.package.name === "phoenix");
    const ghsa = phoenix?.vulnerabilities.find((vulnerability) => vulnerability.id === "GHSA-63mc-hw7g-86rr");
    expect(ghsa?.database_specific?.severity).toBe("MODERATE");
    delete ghsa?.database_specific?.severity;
    expect(readOsvRun(run).advisories.find((advisory) => advisory.id === "EEF-CVE-2026-56812")).toMatchObject({ severity: "moderate", source: "CVSS 6.3" });
  });

  // Test différentiel (leçon de #176) : classées par le seul score CVSS de
  // leur groupe, les règles de l'outil, les avis du corpus donnent le compte
  // qu'osv-scanner imprime lui-même, sur la même exécution.
  it("counts, by CVSS score alone, what osv-scanner prints on the same run", () => {
    const summary = /Total 6 packages affected by (\d+) known vulnerabilities \((\d+) Critical, (\d+) High, (\d+) Medium, (\d+) Low, (\d+) Unknown\)/.exec(readFixture(`${PROBE}/corpus/table.txt`));
    expect(summary).not.toBeNull();
    const { advisories } = readOsvRun(probeRun("corpus"));
    const byScore = (severity: string) => advisories.filter((advisory) => cvssRating(advisory.score ?? "") === severity).length;
    expect([advisories.length, ...["critical", "high", "moderate", "low", "unknown"].map(byScore)]).toEqual(summary?.slice(1).map(Number));
  });
});

describe("auditResults", () => {
  it("judges each severity, audit/unknown included, and a malicious package in audit/malicious, on the lock read", () => {
    const results = auditResults(readOsvRun(probeRun("corpus")), RAW);
    expect(AUDIT_CATEGORIES).toEqual(["malicious", "critical", "high", "moderate", "low", "unknown"]);
    expect(results.map(({ gate, name, kind, outcome, examined }) => ({ gate, name, kind, outcome, examined }))).toEqual(
      AUDIT_CATEGORIES.map((category) => ({ gate: "audit", name: `audit/${category}`, kind: "judged", outcome: category === "unknown" ? "passed" : "failed", examined: 1 })),
    );
    const critical = results.find((result) => result.name === "audit/critical");
    expect(critical?.findings).toEqual(["minimist@1.2.5 GHSA-xvch-5gv4-984h (prod, database_specific.severity CRITICAL)"]);
    expect(critical?.values).toEqual({ packages: 6, advisories: 1, affectedPackages: 1, prodOnly: 1 });
    expect(results.find((result) => result.name === "audit/malicious")?.findings).toEqual(["atez@1.0.0 MAL-2022-1153 (prod, paquet malveillant)"]);
    expect(results.find((result) => result.name === "audit/unknown")?.findings).toEqual([]);
    const total = results.reduce((sum, result) => sum + (result.values.advisories ?? 0), 0);
    expect(total).toBe(38);
    expect(critical?.raw).toEqual(RAW);
  });

  it("passes every severity on a lock without advisory, and on a lock without dependency", () => {
    for (const run of [probeRun("trial"), probeRun("reference")]) {
      const results = auditResults(readOsvRun(run), RAW);
      expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("passed"));
      expect(results.every((result) => result.examined === 1)).toBe(true);
    }
    expect(auditResults(readOsvRun(probeRun("reference")), RAW)[0]?.values).toEqual({ packages: 0, advisories: 0, affectedPackages: 0, prodOnly: 0 });
  });

  it("counts production advisories apart from the dev ones", () => {
    const high = auditResults(readOsvRun(probeRun("corpus")), RAW).find((result) => result.name === "audit/high");
    // Paquets de production du corpus : lodash et minimist ; axios et follow-redirects sont en dev.
    expect(high?.values.prodOnly).toBe(3);
    expect(high?.values.advisories).toBeGreaterThan(3);
  });
});

describe("dependencies declared without a lock", () => {
  it("counts the dependencies a package.json declares, of each kind npm installs", () => {
    expect(declaredDependencies({ name: "x", dependencies: { a: "1" }, devDependencies: { b: "2", c: "3" }, optionalDependencies: { d: "4" }, peerDependencies: { e: "5" } })).toEqual(["a", "b", "c", "d", "e"]);
    expect(declaredDependencies({ name: "x", dependencies: {} })).toEqual([]);
    expect(declaredDependencies(["not", "an", "object"])).toEqual([]);
  });

  it("fails every result on dependencies left unlocked (decision of Karim, 01/12)", () => {
    const results = unlockedResults(["left-pad", "lodash"]);
    expect(results.map(({ name, outcome, examined }) => ({ name, outcome, examined }))).toEqual(AUDIT_CATEGORIES.map((category) => ({ name: `audit/${category}`, outcome: "failed", examined: 1 })));
    expect(results[0]?.findings).toEqual(["dépendances non verrouillées : package.json en déclare 2 (left-pad, lodash), sans package-lock.json"]);
    expect(results[0]?.values).toEqual({ packages: 0, advisories: 0, affectedPackages: 0, prodOnly: 0, unlockedDependencies: 2 });
  });
});

describe("OSV_DB, the frozen OSV npm database", () => {
  it("names the Release of its date and pins its digest", () => {
    expect(OSV_DB).toEqual({
      release: "osv-npm-2026-12-01",
      url: "https://github.com/karAmmi12/migrabench/releases/download/osv-npm-2026-12-01/all.zip",
      source: "https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip",
      size: 222848790,
      sha256: "efab081f39cb8edb905ba7a95a72f77b29537c4b257f0000b673e663595774c1",
      date: "2026-12-01T14:30:11.404309689Z",
    });
  });
});

describe("audit gate", () => {
  it("records osv-scanner and the date and digest of the database in the environment", () => {
    expect(auditGate.tools?.()).toEqual({ "osv-scanner": "2.7.1", "osv-npm": `2026-12-01T14:30:11.404309689Z sha256:${OSV_DB.sha256}` });
  });

  it("refuses, before the candidate, a missing database", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mb-audit-no-db-"));
    const previous = process.env.MB_OSV_DB_DIR;
    process.env.MB_OSV_DB_DIR = dir;
    try {
      const prepared = prepareAudit({ signal: new AbortController().signal } as GateContext);
      await expect(prepared).rejects.toThrow(ToolMissing);
      await expect(prepared).rejects.toThrow(/The OSV npm database is missing at .*; run npm run osv-db/);
    } finally {
      if (previous === undefined) delete process.env.MB_OSV_DB_DIR;
      else process.env.MB_OSV_DB_DIR = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
