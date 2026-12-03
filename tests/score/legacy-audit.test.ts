// Mesure des dépendances Maven du legacy (spec de l'étape 5, « Audit Maven du
// legacy », ADR 0011, #201 ; revue de conception validée par Karim le 03/12,
// points 1, 2, 4, 9 et 10).
//
// Fixtures : les vraies sorties de la sonde de #201
// (tests/fixtures/probe201-7bccdfa/PROVENANCE.md).
import { describe, expect, it } from "vitest";
import { cited, sha256 } from "../../shared/digest.ts";
import { checkLegacyAudit, countByCategory, formatDependencyList, jarsProblem, type LegacyAudit, legacyPom, parseDependencyList, readLegacyScan } from "../../score/legacy-audit.ts";
import { AUDIT_PATH, probeDependencies, probeFiles, probeJars, probeRun } from "./legacy-audit-fixtures.ts";

const COUNTS = { malicious: 0, critical: 0, high: 7, moderate: 0, low: 0, unknown: 0 };

describe("the dependency list of the legacy", () => {
  it("reads the output of mvn dependency:list, and its own versioned form", () => {
    const dependencies = probeDependencies();
    expect(dependencies).toHaveLength(12);
    expect(dependencies[0]).toEqual({ groupId: "antlr", artifactId: "antlr", version: "2.7.2", scope: "compile" });
    expect(parseDependencyList(formatDependencyList(dependencies))).toEqual(dependencies);
  });

  it.each([
    ["a classifier", "   org.example:lib:jar:jdk15:1.0:compile"],
    ["a provided dependency", "   javax.servlet:servlet-api:jar:2.5:provided"],
    ["another packaging", "   org.example:lib:pom:1.0:compile"],
    ["a line that is no coordinate", "   [WARNING] something"],
  ])("refuses %s", (_, line) => {
    expect(() => parseDependencyList(`The following files have been resolved:\n${line}\n`)).toThrow("dependency list");
  });

  it("refuses an empty list and a coordinate listed twice", () => {
    expect(() => parseDependencyList("The following files have been resolved:\n")).toThrow("dependency list");
    expect(() => parseDependencyList("a:b:jar:1:compile\na:b:jar:1:runtime\n")).toThrow("twice");
  });

  it("names exactly the jars of WEB-INF/lib of the real WAR", () => {
    expect(probeJars()).toHaveLength(12);
    expect(jarsProblem(probeDependencies(), probeJars())).toBeUndefined();
  });

  // Test négatif demandé par la revue (point 9).
  it("is refused when it lacks one jar of the WAR", () => {
    const short = probeDependencies().filter(({ artifactId }) => artifactId !== "commons-beanutils");
    expect(jarsProblem(short, probeJars())).toContain("commons-beanutils-1.8.0.jar");
  });

  it("is refused when it declares a jar the WAR does not hold", () => {
    const long = [...probeDependencies(), { groupId: "org.example", artifactId: "ghost", version: "1.0", scope: "compile" as const }];
    expect(jarsProblem(long, probeJars())).toContain("ghost-1.0.jar");
  });

  it("declares every dependency as a direct one in the synthesized pom", () => {
    const pom = legacyPom(probeDependencies());
    expect(pom.match(/<dependency>/g)).toHaveLength(12);
    expect(pom).toContain("<groupId>commons-beanutils</groupId><artifactId>commons-beanutils</artifactId><version>1.8.0</version>");
    expect(pom).not.toContain("<parent>");
  });
});

describe("the scan of the legacy", () => {
  it("reads the 12 packages and 7 high advisories of the real run", () => {
    const advisories = readLegacyScan(probeDependencies(), probeRun());
    expect(countByCategory(advisories)).toEqual(COUNTS);
    expect(new Set(advisories.map((advisory) => advisory.package))).toEqual(new Set(["commons-beanutils:commons-beanutils@1.8.0", "org.apache.struts:struts-core@1.3.10"]));
  });

  it("is refused when the scanner stopped, as without its database", () => {
    expect(() => readLegacyScan(probeDependencies(), probeRun("run-no-database.json"))).toThrow("database");
  });

  it("is refused when the database is not said to be loaded", () => {
    const run = { ...probeRun(), stderr: probeRun().stderr.replace("Loaded Maven local db", "Skipped") };
    expect(() => readLegacyScan(probeDependencies(), run)).toThrow("database");
  });

  it("is refused when it did not run offline", () => {
    const run = { ...probeRun(), args: probeRun().args.filter((arg) => arg !== "--offline") };
    expect(() => readLegacyScan(probeDependencies(), run)).toThrow("--offline");
  });

  it("is refused when the packages read are not the declared dependencies", () => {
    expect(() => readLegacyScan(probeDependencies().slice(1), probeRun())).toThrow("packages");
    const other = probeDependencies().map((entry, index) => (index === 0 ? { ...entry, version: "9.9" } : entry));
    expect(() => readLegacyScan(other, probeRun())).toThrow("antlr:antlr@9.9");
  });
});

describe("a versioned legacy audit", () => {
  it("is accepted as measured, with its counts by category", () => {
    const audit = checkLegacyAudit(probeFiles());
    expect(audit.counts).toEqual(COUNTS);
    expect(audit.packages).toBe(12);
    expect(audit.worktree).toBe("clean");
  });

  it.each<[string, (audit: LegacyAudit) => void, string]>([
    ["another format", (audit) => void (audit.format = "legacy-audit/0" as LegacyAudit["format"]), "format"],
    ["a modified worktree", (audit) => void (audit.worktree = "modified" as "clean"), "worktree"],
    ["no full bench commit", (audit) => void (audit.benchCommit = "7bccdfa"), "bench commit"],
    ["a count rewritten by hand", (audit) => void (audit.counts.high = 6), "counts"],
    ["an advisory removed", (audit) => void audit.advisories.pop(), "advisories"],
    ["another number of packages", (audit) => void (audit.packages = 11), "packages"],
    ["a jar missing from the WAR list", (audit) => void audit.warJars.pop(), "WEB-INF/lib"],
    ["another raw digest", (audit) => void (audit.scan.run = cited(sha256("other"))), "run.json"],
    ["another pom digest", (audit) => void (audit.scan.pom = cited(sha256("other"))), "pom.xml"],
    ["no database date", (audit) => void (audit.database.date = ""), "database"],
    ["a dependency list digest that is not the one of its dependencies", (audit) => void (audit.dependencyList.sha256 = cited(sha256("other"))), "dependency list"],
    ["no digest of the legacy pom.xml", (audit) => void (audit.legacyPom.sha256 = ""), "legacy pom.xml"],
    ["a scanner image not pinned by digest", (audit) => void (audit.scanner.image = "ghcr.io/google/osv-scanner:latest"), "scanner"],
  ])("is refused with %s", (_, change, message) => {
    expect(() => checkLegacyAudit(probeFiles(change))).toThrow(message);
  });

  it("is refused when its pom is not the one of its dependencies", () => {
    const files = probeFiles();
    const pom = legacyPom(probeDependencies().slice(1));
    const audit = JSON.parse(files.text) as LegacyAudit;
    audit.scan.pom = cited(sha256(pom));
    expect(() => checkLegacyAudit({ ...files, text: JSON.stringify(audit), pom })).toThrow("pom.xml");
  });

  it("is refused without any dependency", () => {
    expect(() => checkLegacyAudit(probeFiles((audit) => void ((audit.dependencies = []), (audit.warJars = []))))).toThrow("no dependency");
  });

  it("names its file in a refusal", () => {
    expect(() => checkLegacyAudit({ ...probeFiles(), text: "{" })).toThrow(AUDIT_PATH);
  });
});
