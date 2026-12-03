// `npm run osv-db` : télécharge les deux bases OSV figées de l'audit depuis
// leurs Releases, les vérifie par leur taille et leur sha256, et les range sous
// `<MB_OSV_DB_DIR>/osv-scalibr/<écosystème>/all.zip` (`.osv-db/` par défaut) :
// la base npm de la porte d'audit (gates/tools/osv/db.json, ADR 0009, #137) et
// la base Maven de la mesure du legacy (score/maven/db.json, #201). Une base
// déjà présente et valide est gardée. En CI, `--print-key` écrit la clé du
// cache (les deux sha256), `--print-dir` le dossier et `--print-image` l'image
// épinglée d'osv-scanner, que la CI tire avant les mesures, sans rien
// télécharger.
import { OSV_DB, OSV_SCANNER_IMAGE, osvDbDir } from "../gates/audit.ts";
import { downloadOsvDb, osvDbFile } from "../gates/osv-db.ts";
import { downloadFrozenAsset } from "../shared/frozen-asset.ts";
import { MAVEN_DB, MAVEN_DB_LABEL, mavenDbFile } from "./legacy-audit-run.ts";

const [option] = process.argv.slice(2);
if (option === "--print-key") console.log(`osv-npm-${OSV_DB.sha256}-maven-${MAVEN_DB.sha256}`);
else if (option === "--print-dir") console.log(osvDbDir());
else if (option === "--print-image") console.log(OSV_SCANNER_IMAGE);
else if (option !== undefined) throw new Error(`Unknown option ${option}`);
else {
  const dir = osvDbDir();
  const report = (outcome: "present" | "downloaded", db: { release: string; date: string; sha256: string }, file: string) =>
    console.log(`${outcome === "present" ? "Already present" : "Downloaded"}: ${db.release} (${db.date}, sha256 ${db.sha256}) at ${file}`);
  report(await downloadOsvDb(dir, OSV_DB), OSV_DB, osvDbFile(dir));
  report(await downloadFrozenAsset(mavenDbFile(dir), MAVEN_DB, MAVEN_DB_LABEL), MAVEN_DB, mavenDbFile(dir));
}
