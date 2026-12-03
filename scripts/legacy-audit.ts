// `npm run legacy-audit` : mesure les dépendances Maven du legacy par
// osv-scanner hors ligne, contre la base OSV Maven figée (#201,
// score/legacy-audit.ts), depuis un arbre propre. Écrit
// results/legacy-audit/<identifiant>/ : legacy-audit.json, le pom.xml de
// synthèse et run.json. La campagne cite legacy-audit.json par son empreinte.
//
// `npm run legacy-audit -- --list` : écrit la liste versionnée
// (score/maven/legacy-dependencies.txt) depuis Maven, à commiter avant la
// mesure.
//
// Ne touche pas à la pile et ne prend pas le verrou du banc : il construit
// l'étape Maven du legacy et lance osv-scanner dans des conteneurs jetables.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OSV_SCANNER_IMAGE, OSV_SCANNER_VERSION, osvDbDir } from "../gates/audit.ts";
import { buildLegacyAudit, DEPENDENCY_LIST, formatDependencyList, jarsProblem, LEGACY_POM, parseDependencyList, parseWarJars } from "../score/legacy-audit.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { verifyFrozenAsset } from "../shared/frozen-asset.ts";
import { spawnCommand } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";
import { listLegacyDependencies, MAVEN_DB, MAVEN_DB_LABEL, mavenDbFile, scanLegacy } from "./legacy-audit-run.ts";

const git = async (...args: string[]) => (await spawnCommand("git", ["-C", ROOT, ...args])).stdout.trim();

async function requireCleanWorktree(): Promise<string> {
  const changes = await git("status", "--porcelain");
  if (changes !== "") throw new Error(`The legacy audit is measured on a clean worktree:\n${changes}`);
  return git("rev-parse", "HEAD");
}

async function listFromMaven() {
  const { dependencies: listing, war } = await listLegacyDependencies();
  const dependencies = parseDependencyList(listing);
  const warJars = parseWarJars(war);
  const problem = jarsProblem(dependencies, warJars);
  if (problem !== undefined) throw new Error(problem);
  return { dependencies, warJars, text: formatDependencyList(dependencies) };
}

async function writeList(): Promise<void> {
  const { dependencies, text } = await listFromMaven();
  await writeFile(join(ROOT, DEPENDENCY_LIST), text);
  console.log(`${dependencies.length} dependencies written to ${DEPENDENCY_LIST}`);
}

async function measure(): Promise<void> {
  const benchCommit = await requireCleanWorktree();
  const dbDir = osvDbDir();
  const problem = await verifyFrozenAsset(mavenDbFile(dbDir), MAVEN_DB, MAVEN_DB_LABEL);
  if (problem !== undefined) throw new Error(`${problem}; run npm run osv-db`);
  const measuredAt = new Date().toISOString();
  const measureId = `${measuredAt.replace(/\.\d+Z$/, "Z").replace(/[-:]/g, "")}-${benchCommit.slice(0, 7)}`;
  const listed = await listFromMaven();
  const versioned = await readFile(join(ROOT, DEPENDENCY_LIST), "utf8");
  if (versioned !== listed.text) throw new Error(`${DEPENDENCY_LIST} is not the list Maven gives; run npm run legacy-audit -- --list and commit it`);
  const { pom, run } = await scanLegacy(listed.dependencies, dbDir);
  const runText = `${JSON.stringify(run, null, 2)}\n`;
  const { release, size, sha256: digest, date } = MAVEN_DB;
  const audit = buildLegacyAudit({
    measureId,
    measuredAt,
    benchCommit,
    legacyPomSha256: cited(sha256(await readFile(join(ROOT, LEGACY_POM)))),
    dependencyListSha256: cited(sha256(versioned)),
    dependencies: listed.dependencies,
    warJars: listed.warJars,
    scanner: { version: OSV_SCANNER_VERSION, image: OSV_SCANNER_IMAGE },
    database: { release, size, sha256: digest, date },
    pom,
    run: runText,
  });
  if ((await requireCleanWorktree()) !== benchCommit) throw new Error("HEAD moved during the legacy audit");
  const directory = join("results", "legacy-audit", measureId);
  await mkdir(join(ROOT, directory), { recursive: true });
  const text = `${JSON.stringify(audit, null, 2)}\n`;
  await writeFile(join(ROOT, directory, "legacy-audit.json"), text);
  await writeFile(join(ROOT, directory, "pom.xml"), pom);
  await writeFile(join(ROOT, directory, "run.json"), runText);
  console.log(`${directory}/legacy-audit.json ${cited(sha256(text))}`);
  console.log(`${audit.packages} packages, advisories: ${Object.entries(audit.counts).map(([category, count]) => `${category} ${count}`).join(", ")}`);
}

const [option] = process.argv.slice(2);
if (option === "--list") await writeList();
else if (option !== undefined) throw new Error(`Unknown option ${option}`);
else await measure();
