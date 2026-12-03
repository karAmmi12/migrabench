// Entrées de la mesure d'audit du legacy tirées des vraies sorties de la sonde
// de #201 (tests/fixtures/probe201-7bccdfa/PROVENANCE.md), partagées par les
// tests de la mesure, de la comparaison et de la campagne. Seuls les champs
// que chaque test regarde changent ensuite.
import type { OsvRun } from "../../gates/audit.ts";
import { OSV_SCANNER_IMAGE, OSV_SCANNER_VERSION } from "../../gates/audit.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { buildLegacyAudit, formatDependencyList, type LegacyAudit, legacyPom, parseDependencyList, parseWarJars, type VersionedLegacyAudit } from "../../score/legacy-audit.ts";
import { readFixture, readJsonFixture } from "../real-fixtures.ts";

const PROBE = "probe201-7bccdfa";

export const probeDependencies = () => parseDependencyList(readFixture(`${PROBE}/dependencies.txt`));
export const probeJars = () => parseWarJars(readFixture(`${PROBE}/war.txt`));
export const probeRun = (file = "run.json") => readJsonFixture<OsvRun>(`${PROBE}/${file}`);

export const PROBE_DATABASE = {
  release: "osv-maven-2026-12-02",
  size: 10582037,
  sha256: "33b7dee6b64579c8d46884c8c57a95bb6498bd8e2a1725aad36e4d9c4d192afc",
  date: "2026-12-02T16:30:04.144723922Z",
};

// Empreinte du pom.xml du legacy au commit des mesures de référence : une
// valeur de test, que seule la campagne rapproche de la mesure.
export const PROBE_LEGACY_POM = cited(sha256("pom"));

export const AUDIT_PATH = "results/legacy-audit/20261203T100000Z-7bccdfa/legacy-audit.json";

export function probeFiles(change: (audit: LegacyAudit) => void = () => {}): VersionedLegacyAudit {
  const dependencies = probeDependencies();
  const pom = legacyPom(dependencies);
  const run = `${JSON.stringify(probeRun(), null, 2)}\n`;
  const audit = buildLegacyAudit({
    measureId: "20261203T100000Z-7bccdfa",
    measuredAt: "2026-12-03T10:00:00.000Z",
    benchCommit: "7bccdfa72be375514d36c977fe9d7e28a1e93563",
    legacyPomSha256: PROBE_LEGACY_POM,
    dependencyListSha256: cited(sha256(formatDependencyList(dependencies))),
    dependencies,
    warJars: probeJars(),
    scanner: { version: OSV_SCANNER_VERSION, image: OSV_SCANNER_IMAGE },
    database: { ...PROBE_DATABASE },
    pom,
    run,
  });
  change(audit);
  return { path: AUDIT_PATH, text: `${JSON.stringify(audit, null, 2)}\n`, pom, run };
}
