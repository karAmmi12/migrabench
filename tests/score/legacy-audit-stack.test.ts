// La mesure du legacy relancée sur la vraie pile (#201, point 12 de la revue
// de conception) : le WAR de l'image `migrabench-legacy` porte les jars de la
// liste versionnée, et osv-scanner 2.7.1, sans réseau, contre la base figée
// (`npm run osv-db`), rend les avis des mesures versionnées.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { osvDbDir } from "../../gates/audit.ts";
import { MAVEN_DB, MAVEN_DB_LABEL, mavenDbFile, scanLegacy } from "../../scripts/legacy-audit-run.ts";
import { DEPENDENCY_LIST, jarsProblem, type LegacyAudit, parseDependencyList, parseWarJars, readLegacyScan } from "../../score/legacy-audit.ts";
import { verifyFrozenAsset } from "../../shared/frozen-asset.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";

const dependencies = () => parseDependencyList(readFileSync(join(ROOT, DEPENDENCY_LIST), "utf8"));

// Les mesures versionnées faites avec la base en vigueur.
function current(): LegacyAudit[] {
  const directory = join(ROOT, "results", "legacy-audit");
  return readdirSync(directory)
    .map((id) => JSON.parse(readFileSync(join(directory, id, "legacy-audit.json"), "utf8")) as LegacyAudit)
    .filter(({ database }) => database.sha256 === MAVEN_DB.sha256);
}

describe("the Maven audit of the legacy on the real stack", () => {
  it("lists exactly the jars of the WAR of the legacy image", async () => {
    const { stdout } = await spawnCommand("docker", ["run", "--rm", "--network", "none", "--entrypoint", "jar", "migrabench-legacy", "tf", "/usr/local/tomcat/webapps/ROOT.war"]);
    expect(parseWarJars(stdout)).toHaveLength(dependencies().length);
    expect(jarsProblem(dependencies(), parseWarJars(stdout))).toBeUndefined();
  });

  it("scans the dependency list again and finds the advisories of the versioned measure", async () => {
    expect(await verifyFrozenAsset(mavenDbFile(osvDbDir()), MAVEN_DB, MAVEN_DB_LABEL)).toBeUndefined();
    const { run } = await scanLegacy(dependencies(), osvDbDir());
    const advisories = readLegacyScan(dependencies(), run);
    const measures = current();
    expect(measures.length).toBeGreaterThan(0);
    for (const measure of measures) expect(advisories).toEqual(measure.advisories);
  }, 120_000);

  // Témoin : sans la base, aucun avis n'est cru.
  it("gives no measure without the database", async () => {
    const { run } = await scanLegacy(dependencies(), join(ROOT, "tests", "fixtures", "probe201-7bccdfa"));
    expect(() => readLegacyScan(dependencies(), run)).toThrow("database");
  }, 120_000);
});
