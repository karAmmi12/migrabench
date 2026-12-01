// `npm run osv-db` : télécharge la base OSV npm figée de la porte d'audit
// (gates/tools/osv/db.json, ADR 0009, #137) depuis sa Release, la vérifie
// par sa taille et son sha256, et la range sous
// `<MB_OSV_DB_DIR>/osv-scalibr/npm/all.zip` (`.osv-db/` par défaut). Une base
// déjà présente et valide est gardée. En CI, `--print-key` écrit la clé du
// cache (`osv-npm-<sha256>`), `--print-dir` le dossier et `--print-image`
// l'image épinglée d'osv-scanner, que la CI tire avant les mesures, sans rien
// télécharger.
import { OSV_DB, OSV_SCANNER_IMAGE, osvDbDir } from "../gates/audit.ts";
import { downloadOsvDb, osvDbFile } from "../gates/osv-db.ts";

const [option] = process.argv.slice(2);
if (option === "--print-key") console.log(`osv-npm-${OSV_DB.sha256}`);
else if (option === "--print-dir") console.log(osvDbDir());
else if (option === "--print-image") console.log(OSV_SCANNER_IMAGE);
else if (option !== undefined) throw new Error(`Unknown option ${option}`);
else {
  const dir = osvDbDir();
  const outcome = await downloadOsvDb(dir, OSV_DB);
  console.log(`${outcome === "present" ? "Already present" : "Downloaded"}: ${OSV_DB.release} (${OSV_DB.date}, sha256 ${OSV_DB.sha256}) at ${osvDbFile(dir)}`);
}
