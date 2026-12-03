// Les mesures versionnées du legacy (results/legacy-audit/), lues pour les
// tests : ce ne sont pas des copies, ce sont les mesures elles-mêmes (#201).
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_POM, type VersionedLegacyAudit } from "../../score/legacy-audit.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";

const DIRECTORY = "results/legacy-audit";

export function versionedLegacyAudits(): VersionedLegacyAudit[] {
  return readdirSync(join(ROOT, DIRECTORY))
    .sort()
    .map((id) => {
      const read = (file: string) => readFileSync(join(ROOT, DIRECTORY, id, file), "utf8");
      return { path: `${DIRECTORY}/${id}/legacy-audit.json`, text: read("legacy-audit.json"), pom: read("pom.xml"), run: read("run.json") };
    });
}

// Contenu d'un fichier du dépôt à un commit.
export function fileAt(commit: string, path: string): Buffer {
  return execFileSync("git", ["-C", ROOT, "show", `${commit}:${path}`]);
}

export function legacyPomAt(commit: string): string {
  return cited(sha256(fileAt(commit, LEGACY_POM)));
}
