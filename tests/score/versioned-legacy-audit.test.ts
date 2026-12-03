// Les mesures versionnées du legacy (results/legacy-audit/), #201 : chacune
// tient à son contrôle et aux fichiers de son commit, et la plus récente porte
// sur le legacy, la liste, la base et l'outil en vigueur (point 10 de la revue
// de conception). Changer le pom.xml, la liste ou la base demande une
// nouvelle mesure.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OSV_SCANNER_IMAGE } from "../../gates/audit.ts";
import { MAVEN_DB } from "../../scripts/legacy-audit-run.ts";
import { checkLegacyAudit, DEPENDENCY_LIST, formatDependencyList, LEGACY_POM } from "../../score/legacy-audit.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import { fileAt, legacyPomAt, versionedLegacyAudits } from "./versioned-legacy-audits.ts";

const audits = versionedLegacyAudits();
const current = (file: string) => cited(sha256(readFileSync(join(ROOT, file))));

describe("the versioned audits of the legacy", () => {
  it("exist", () => {
    expect(audits.length).toBeGreaterThan(0);
  });

  it.each(audits.map((files) => [files.path, files] as const))("%s holds, against the files of its bench commit", (_, files) => {
    const audit = checkLegacyAudit(files);

    expect(files.path).toContain(`/${audit.measureId}/`);
    expect(audit.measureId.endsWith(audit.benchCommit.slice(0, 7))).toBe(true);
    expect(audit.legacyPom.sha256).toBe(legacyPomAt(audit.benchCommit));
    const list = fileAt(audit.benchCommit, DEPENDENCY_LIST);
    expect(audit.dependencyList.sha256).toBe(cited(sha256(list)));
    expect(formatDependencyList(audit.dependencies)).toBe(list.toString("utf8"));
    // La base et l'outil que la mesure déclare sont ceux de son commit : sa
    // date n'est pas crue sur parole.
    const { release, size, sha256: digest, date } = JSON.parse(fileAt(audit.benchCommit, "score/maven/db.json").toString("utf8")) as typeof MAVEN_DB;
    expect(audit.database).toEqual({ release, size, sha256: digest, date });
    expect(fileAt(audit.benchCommit, "gates/audit.ts").toString("utf8")).toContain(`"${audit.scanner.image}"`);
  });

  it("measure the current legacy, dependency list, database and scanner", () => {
    const latest = checkLegacyAudit(audits.at(-1)!);

    expect(latest.legacyPom.sha256).toBe(current(LEGACY_POM));
    expect(latest.dependencyList.sha256).toBe(current(DEPENDENCY_LIST));
    const { release, size, sha256: digest, date } = MAVEN_DB;
    expect(latest.database).toEqual({ release, size, sha256: digest, date });
    expect(latest.scanner.image).toBe(OSV_SCANNER_IMAGE);
  });
});
