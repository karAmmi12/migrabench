// Porte d'audit des dépendances (#137) : lecture des vraies sorties
// d'osv-scanner 2.7.1 hors ligne (tests/fixtures/probe137-c05681b/).
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUDIT_CATEGORIES, auditGate, auditResults, cvssRating, declaredDependencies, OSV_DB, osvDbDir, type OsvRun, prepareAudit, readInstalledTree, readOsvRun, synthesizedLock, unlockedResults } from "../../gates/audit.ts";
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
  it("cites the unreadable installed packages, and never passes a result while some are", () => {
    const results = auditResults(readOsvRun(probeRun("trial")), RAW, ["node_modules/broken : package.json illisible"]);
    expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("not-evaluable"));
    expect(results[0]).toMatchObject({ findings: ["node_modules/broken : package.json illisible"], values: { unreadablePackages: 1 } });
    expect(auditResults(readOsvRun(probeRun("corpus")), RAW, ["node_modules/broken : package.json illisible"])[0]?.outcome).toBe("failed");
  });

  it("judges each severity, audit/unknown included, and a malicious package in audit/malicious, on the lock read", () => {
    const results = auditResults(readOsvRun(probeRun("corpus")), RAW);
    expect(AUDIT_CATEGORIES).toEqual(["malicious", "critical", "high", "moderate", "low", "unknown"]);
    expect(results.map(({ gate, name, kind, outcome, examined }) => ({ gate, name, kind, outcome, examined }))).toEqual(
      AUDIT_CATEGORIES.map((category) => ({ gate: "audit", name: `audit/${category}`, kind: "judged", outcome: category === "unknown" ? "passed" : "failed", examined: 1 })),
    );
    const critical = results.find((result) => result.name === "audit/critical");
    expect(critical?.findings).toEqual(["minimist@1.2.5 GHSA-xvch-5gv4-984h (prod, database_specific.severity CRITICAL)"]);
    expect(critical?.values).toEqual({ packages: 6, advisories: 1, affectedPackages: 1, prodOnly: 1, unreadablePackages: 0 });
    expect(results.find((result) => result.name === "audit/malicious")?.findings).toEqual(["atez@1.0.0 MAL-2022-1153 (prod, paquet malveillant)"]);
    expect(results.find((result) => result.name === "audit/unknown")?.findings).toEqual([]);
    const total = results.reduce((sum, result) => sum + (result.values.advisories ?? 0), 0);
    expect(total).toBe(38);
    expect(critical?.raw).toEqual(RAW);
  });

  it("fails audit/unknown on an advisory that is not MAL- and has neither GitHub severity nor CVSS score", () => {
    const run = probeRun("corpus");
    // Seuls changements de la copie : la gravité GitHub et le score du groupe de GHSA-29mw-wpgm-hmr9 (lodash).
    const output = run.output as { results: { packages: { package: { name: string }; vulnerabilities: { id: string; database_specific?: Record<string, unknown> }[]; groups: { ids: string[]; max_severity: string }[] }[] }[] };
    const lodash = output.results[0]?.packages.find((entry) => entry.package.name === "lodash");
    const vulnerability = lodash?.vulnerabilities.find((entry) => entry.id === "GHSA-29mw-wpgm-hmr9");
    const group = lodash?.groups.find((entry) => entry.ids.includes("GHSA-29mw-wpgm-hmr9"));
    expect([vulnerability?.database_specific?.severity, group?.max_severity]).toEqual(["MODERATE", "5.3"]);
    delete vulnerability?.database_specific?.severity;
    if (group !== undefined) group.max_severity = "";
    const unknown = auditResults(readOsvRun(run), RAW).find((result) => result.name === "audit/unknown");
    expect(unknown).toMatchObject({ outcome: "failed", findings: ["lodash@4.17.15 GHSA-29mw-wpgm-hmr9 (prod, sans gravité)"] });
  });

  it("passes every severity on a lock without advisory, and on a lock without dependency", () => {
    for (const run of [probeRun("trial"), probeRun("reference")]) {
      const results = auditResults(readOsvRun(run), RAW);
      expect(results.map((result) => result.outcome)).toEqual(Array(6).fill("passed"));
      expect(results.every((result) => result.examined === 1)).toBe(true);
    }
    expect(auditResults(readOsvRun(probeRun("reference")), RAW)[0]?.values).toEqual({ packages: 0, advisories: 0, affectedPackages: 0, prodOnly: 0, unreadablePackages: 0 });
  });

  it("counts production advisories apart from the dev ones", () => {
    const high = auditResults(readOsvRun(probeRun("corpus")), RAW).find((result) => result.name === "audit/high");
    // Paquets de production du corpus : lodash et minimist ; axios et follow-redirects sont en dev.
    expect(high?.values.prodOnly).toBe(3);
    expect(high?.values.advisories).toBeGreaterThan(3);
  });
});

// Arbre installé par l'étape `fetch` de la construction (`npm ci
// --ignore-scripts`), bâti à la main pour la lecture : seuls comptent les
// package.json des paquets et le lock caché de npm.
async function installedTree(): Promise<string> {
  const fetched = await mkdtemp(join(tmpdir(), "mb-audit-tree-"));
  const pkg = async (path: string, content: unknown) => {
    await mkdir(join(fetched, path), { recursive: true });
    await writeFile(join(fetched, path, "package.json"), typeof content === "string" ? content : JSON.stringify(content));
  };
  await pkg("node_modules/minimist", { name: "minimist", version: "1.2.5" });
  // Nom et version falsifiés dans le lock : seul le contenu installé compte.
  await pkg("node_modules/fake-innocent-pkg", { name: "minimist", version: "1.2.6" });
  await pkg("node_modules/@scope/x", { name: "@scope/x", version: "2.0.0" });
  await pkg("node_modules/@scope/x/node_modules/nested", { name: "nested", version: "0.1.0" });
  await pkg("node_modules/broken", "{ not json");
  await mkdir(join(fetched, "node_modules", ".bin"), { recursive: true });
  // Dépendance locale (`file:vendor/atez`) : npm la lie par un lien symbolique.
  await pkg("vendor/atez", { name: "atez", version: "1.0.0" });
  await symlink("../vendor/atez", join(fetched, "node_modules", "atez"));
  // Lien qui sort de l'arbre : jamais suivi.
  await symlink(tmpdir(), join(fetched, "node_modules", "outside"));
  await writeFile(join(fetched, "node_modules", ".package-lock.json"), JSON.stringify({ packages: { "node_modules/@scope/x": { version: "2.0.0", dev: true } } }));
  return fetched;
}

describe("installed tree (decision of Karim, 01/12)", () => {
  it("reads the name and version of each installed package from its own package.json", async () => {
    const fetched = await installedTree();
    try {
      expect(await readInstalledTree(fetched)).toEqual({
        packages: [
          { path: "node_modules/@scope/x", name: "@scope/x", version: "2.0.0", dev: true },
          { path: "node_modules/@scope/x/node_modules/nested", name: "nested", version: "0.1.0", dev: false },
          { path: "node_modules/atez", name: "atez", version: "1.0.0", dev: false },
          { path: "node_modules/fake-innocent-pkg", name: "minimist", version: "1.2.6", dev: false },
          { path: "node_modules/minimist", name: "minimist", version: "1.2.5", dev: false },
        ],
        unreadable: ["node_modules/broken : package.json illisible", "node_modules/outside : lien hors de l'arbre installé"],
      });
    } finally {
      await rm(fetched, { recursive: true, force: true });
    }
  });

  it("reads a fetch without node_modules as an empty tree", async () => {
    const fetched = await mkdtemp(join(tmpdir(), "mb-audit-tree-"));
    try {
      expect(await readInstalledTree(fetched)).toEqual({ packages: [], unreadable: [] });
    } finally {
      await rm(fetched, { recursive: true, force: true });
    }
  });

  it("writes a lock that names each installed package as osv-scanner reads it, from the public registry", () => {
    const lock = synthesizedLock([{ path: "node_modules/fake-innocent-pkg", name: "minimist", version: "1.2.6", dev: true }]);
    expect(lock).toEqual({
      name: "installed-tree",
      lockfileVersion: 3,
      requires: true,
      packages: {
        "": { name: "installed-tree" },
        "node_modules/fake-innocent-pkg": { name: "minimist", version: "1.2.6", resolved: "https://registry.npmjs.org/minimist/-/minimist-1.2.6.tgz", dev: true },
      },
    });
    expect(synthesizedLock([{ path: "node_modules/@scope/x", name: "@scope/x", version: "2.0.0", dev: false }]).packages["node_modules/@scope/x"]).toEqual({ name: "@scope/x", version: "2.0.0", resolved: "https://registry.npmjs.org/@scope/x/-/x-2.0.0.tgz" });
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
      release: "osv-npm-2026-12-11",
      url: "https://github.com/karAmmi12/migrabench/releases/download/osv-npm-2026-12-11/all.zip",
      source: "https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip",
      size: 224192143,
      sha256: "2f82c1a14b49eb99f18d6019e43980de424a6595ca83f02b0cb94ead46b7ec54",
      date: "2026-12-11T07:30:16.722261713Z",
    });
  });
});

describe("audit gate", () => {
  it("records osv-scanner and the date and digest of the database in the environment", () => {
    expect(auditGate.tools?.()).toEqual({ "osv-scanner": "2.7.1", "osv-npm": `2026-12-11T07:30:16.722261713Z sha256:${OSV_DB.sha256}` });
  });

  it("resolves a relative MB_OSV_DB_DIR, which Docker would take for a named volume, and ignores an empty one", () => {
    const previous = process.env.MB_OSV_DB_DIR;
    try {
      process.env.MB_OSV_DB_DIR = "relative-osv-db";
      expect(osvDbDir()).toBe(join(process.cwd(), "relative-osv-db"));
      process.env.MB_OSV_DB_DIR = "";
      expect(osvDbDir()).toMatch(/\/\.osv-db$/);
    } finally {
      if (previous === undefined) delete process.env.MB_OSV_DB_DIR;
      else process.env.MB_OSV_DB_DIR = previous;
    }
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
