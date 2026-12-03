// Porte d'audit des dépendances (spec de l'étape 4, « Audit des dépendances »,
// ADR 0009, #137).
//
// osv-scanner, épinglé par le banc (image officielle, par empreinte), en mode
// hors ligne (`--offline`), sans réseau, sur le package-lock.json du dossier
// remis, contre une copie figée de la base OSV de l'écosystème npm :
// - la base est l'asset d'une Release du dépôt, `osv-npm-<date>`, dont
//   gates/tools/osv/db.json versionne l'URL, la taille, le sha256 et la date.
//   La date est le plus grand champ `modified` de ses avis (décision de Karim
//   du 01/12). `npm run osv-db` la télécharge, la vérifie et la range sous
//   `<MB_OSV_DB_DIR>/osv-scalibr/npm/all.zip` (`.osv-db/` par défaut) ;
// - la préparation refuse une base absente ou d'une autre empreinte
//   (`tool-missing`, `before-candidate`) ;
// - la date et l'empreinte de la base sont dans `environment.gateTools`
//   (`osv-npm`), et chaque résultat cite la base par son empreinte dans `raw`,
//   à côté de la sortie d'osv-scanner (décision de Karim du 01/12) ;
// - seul le lock est copié dans le conteneur : un `osv-scanner.toml` du
//   candidat, qui pourrait ignorer des avis, n'est jamais lu.
//
// Six résultats jugés, `audit/malicious`, `critical`, `high`, `moderate`,
// `low` et `unknown`, chacun `failed` dès un avis de sa catégorie. Un avis est
// un groupe d'alias d'osv-scanner sur un paquet (nom et version), comme le
// compte l'outil. Un groupe qui contient un avis `MAL-` (paquet malveillant)
// va dans `audit/malicious`, jamais dans `audit/unknown` (décision de Karim du
// 01/12). Sinon, sa gravité est la plus haute `database_specific.severity` des avis du groupe ;
// sans elle, le score CVSS du groupe (`max_severity`, calculé par l'outil sur
// les vecteurs de `severity[]`), classé par le barème CVSS 3.0 comme le fait
// osv-scanner (`CalculateRating`) ; sans score, ou à 0, `unknown`.
//
// `examined` : le nombre de locks lus, 1 ou 0 (décision de Karim du 01/12,
// comme le poids du bundle) : un lock sans dépendance, celui du candidat de
// référence, est évalué et passe. Sans package-lock.json à la racine
// (décision de Karim du 01/12), le package.json est lu (`examined` 1) : s'il
// déclare des dépendances, les six résultats sont `failed` (« dépendances non
// verrouillées ») ; sinon ils passent. Seul un candidat sans package.json est
// `not-evaluable`. Le contrat du candidat refuse déjà, avant la construction,
// un candidat sans l'un ou l'autre (runner/contract.ts) : dans une mesure, la
// porte ne voit pas ce cas.
//
// `values` de chaque résultat : `packages` (les paquets du lock),
// `advisories` (les avis de cette gravité), `affectedPackages` (les paquets
// qu'ils touchent) et `prodOnly` (ceux de ces avis qui touchent un paquet hors
// du groupe `dev`). `findings` : une ligne par avis de cette gravité. `raw` :
// `gates/audit/run.json` (la commande, son code, ses sorties et la sortie JSON
// d'osv-scanner) et la base, `osv-scalibr/npm/all.zip`, par son empreinte.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { NPM_REGISTRY } from "../runner/build.ts";
import { dockerUser } from "../runner/container-user.ts";
import { cited } from "../shared/digest.ts";
import { DOCKER_TIMEOUTS } from "../shared/docker-timeouts.ts";
import { spawnCommand } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";
import type { GateContext } from "./context.ts";
import { osvDbFile, verifyOsvDb } from "./osv-db.ts";
import { saveGateRaw } from "./raw.ts";
import type { Gate } from "./registry.ts";
import { type GateResult, judged } from "./result.ts";
import { ToolMissing } from "./tool-missing.ts";
import { runContainer } from "./tsc.ts";

const GATE = "audit";
// Délai de conception, généreux : osv-scanner charge la base (212 Mio) puis
// lit un lock. Étalonné par #100.
const AUDIT_TIMEOUT_MS = 10 * 60_000;
export const OSV_SCANNER_VERSION = "2.7.1";
// Image officielle d'osv-scanner, épinglée par l'empreinte de son index
// (multi-plateforme), relevée le 01/12 par `docker buildx imagetools inspect`.
export const OSV_SCANNER_IMAGE = "ghcr.io/google/osv-scanner:v2.7.1@sha256:a70ffffc2bfd33482953e5d6b64c6fcdb30239717a07b0f0d3ab2859ce3e4cde";

export interface OsvDb {
  release: string;
  url: string;
  source: string;
  size: number;
  sha256: string;
  date: string;
}
// Base OSV npm figée, versionnée dans gates/tools/osv/db.json.
export const OSV_DB = JSON.parse(readFileSync(join(ROOT, "gates", "tools", "osv", "db.json"), "utf8")) as OsvDb;
// Clé de la base dans `raw` : son chemin sous le dossier de la base.
export const OSV_DB_RAW_KEY = "osv-scalibr/npm/all.zip";

export const AUDIT_SEVERITIES = ["critical", "high", "moderate", "low", "unknown"] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];
// Nom du résultat d'une gravité : `audit/<gravité>`, comme la spec l'écrit.
// Une gravité seule (`unknown`) serait un mot cherché par le témoin de la
// copie expurgée, qui le trouve dans le legacy (#125).
const resultName = (category: AuditCategory) => `audit/${category}`;
// Catégories des résultats : les paquets malveillants, puis les gravités.
export const AUDIT_CATEGORIES = ["malicious", ...AUDIT_SEVERITIES] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];
// Avis d'un paquet malveillant : identifiant `MAL-` (base OSV, source
// OpenSSF Malicious Packages).
const isMalicious = (id: string) => id.startsWith("MAL-");

// Note d'un score CVSS par le barème CVSS 3.0, que suit osv-scanner 2.7.1
// (`internal/utility/severity/severity.go`, `CalculateRating`) : 9.0 et plus
// critique, 7.0 haute, 4.0 moyenne (`moderate`), 0.1 basse. Un score nul
// (`NONE`) ou illisible n'a pas de note : `unknown`.
export function cvssRating(score: string): AuditSeverity {
  const value = score.trim() === "" ? Number.NaN : Number(score);
  if (!Number.isFinite(value) || value <= 0 || value > 10) return "unknown";
  if (value >= 9) return "critical";
  if (value >= 7) return "high";
  if (value >= 4) return "moderate";
  return "low";
}

// Gravités de GitHub (`database_specific.severity`), de la plus haute à la
// plus basse. Une autre valeur n'est pas lue : le score CVSS prend le relais.
const GITHUB_SEVERITIES: Record<string, AuditSeverity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "moderate", LOW: "low" };

export interface Advisory {
  // Identifiant qui représente le groupe (le premier, comme l'outil).
  id: string;
  ids: string[];
  // `nom@version`.
  package: string;
  // Paquet du seul groupe `dev` du lock.
  dev: boolean;
  severity: AuditCategory;
  // D'où vient la catégorie : `paquet malveillant`,
  // `database_specific.severity <VALEUR>`, `CVSS <score>` ou `sans gravité`.
  source: string;
  // Score CVSS du groupe, calculé par osv-scanner, s'il en a un.
  score?: string;
}

export interface OsvRun {
  args: string[];
  code: number;
  stdout: string;
  stderr: string;
  // Sortie JSON d'osv-scanner (`--format json`), absente sans paquet.
  output: unknown;
}

export interface OsvReading {
  packages: number;
  advisories: Advisory[];
}

interface OsvPackage {
  package?: { name?: string; version?: string };
  dependency_groups?: string[];
  vulnerabilities?: { id?: string; database_specific?: { severity?: unknown } }[];
  groups?: { ids?: string[]; max_severity?: string }[];
}

// Lit une exécution d'osv-scanner : code 0 (aucun avis) ou 1 (des avis), avec
// une sortie JSON ; code 128 quand le lock n'a aucun paquet (« found 0
// packages », relevé sur le lock du candidat de référence). Tout autre arrêt
// est une erreur.
export function readOsvRun(run: OsvRun): OsvReading {
  if (run.code === 128 && /found 0 packages/.test(run.stderr) && /No package sources found/.test(run.stderr)) return { packages: 0, advisories: [] };
  if (run.code !== 0 && run.code !== 1) throw new Error(`osv-scanner stopped with code ${run.code}: ${run.stderr.trim().slice(-1000)}`);
  if (run.output === null || typeof run.output !== "object") throw new Error(`osv-scanner wrote no JSON output (code ${run.code})`);
  const results = (run.output as { results?: { packages?: OsvPackage[] }[] }).results ?? [];
  // Paquets dédoublonnés par nom et version, comme l'outil ; dev seulement si
  // chacune de ses entrées l'est.
  const packages = new Map<string, OsvPackage[]>();
  for (const entry of results.flatMap((result) => result.packages ?? [])) {
    const key = `${entry.package?.name ?? "?"}@${entry.package?.version ?? "?"}`;
    packages.set(key, [...(packages.get(key) ?? []), entry]);
  }
  const advisories: Advisory[] = [];
  for (const [key, entries] of packages) {
    const dev = entries.every((entry) => (entry.dependency_groups ?? []).includes("dev"));
    const seen = new Set<string>();
    for (const entry of entries) {
      for (const group of entry.groups ?? []) {
        const ids = group.ids ?? [];
        const id = ids[0];
        if (id === undefined || seen.has(id)) continue;
        seen.add(id);
        const github = (entry.vulnerabilities ?? [])
          .filter((vulnerability) => vulnerability.id !== undefined && ids.includes(vulnerability.id))
          .map((vulnerability) => vulnerability.database_specific?.severity)
          .filter((value): value is string => typeof value === "string" && value in GITHUB_SEVERITIES)
          .sort((a, b) => AUDIT_SEVERITIES.indexOf(GITHUB_SEVERITIES[a] as AuditSeverity) - AUDIT_SEVERITIES.indexOf(GITHUB_SEVERITIES[b] as AuditSeverity))[0];
        const score = group.max_severity === undefined || group.max_severity === "" ? undefined : group.max_severity;
        const fromScore = score === undefined ? "unknown" : cvssRating(score);
        const [severity, source]: [AuditCategory, string] = ids.some(isMalicious)
          ? ["malicious", "paquet malveillant"]
          : github !== undefined ? [GITHUB_SEVERITIES[github] as AuditSeverity, `database_specific.severity ${github}`] : fromScore !== "unknown" ? [fromScore, `CVSS ${score}`] : ["unknown" as const, "sans gravité"];
        advisories.push({ id, ids, package: key, dev, severity, source, ...(score === undefined ? {} : { score }) });
      }
    }
  }
  return { packages: packages.size, advisories };
}

// Les six résultats jugés, sur un lock lu. `unreadable` : les paquets
// installés qui n'ont pas pu être lus ; cités après les avis, ils empêchent
// un résultat sans avis de passer (`not-evaluable`).
export function auditResults({ packages, advisories }: OsvReading, raw: Record<string, string>, unreadable: readonly string[] = []): GateResult[] {
  return AUDIT_CATEGORIES.map((severity) => {
    const found = advisories.filter((advisory) => advisory.severity === severity);
    const findings = [...found.map((advisory) => `${advisory.package} ${advisory.id} (${advisory.dev ? "dev" : "prod"}, ${advisory.source})`).sort(), ...unreadable];
    const values = { packages, advisories: found.length, affectedPackages: new Set(found.map((advisory) => advisory.package)).size, prodOnly: found.filter((advisory) => !advisory.dev).length, unreadablePackages: unreadable.length };
    return judged({ gate: GATE, name: resultName(severity), examined: 1, passed: found.length === 0, evaluable: unreadable.length === 0, findings, values, raw });
  });
}

// Les six résultats d'un candidat sans package.json.
function notEvaluable(finding: string): GateResult[] {
  return AUDIT_CATEGORIES.map((category) => judged({ gate: GATE, name: resultName(category), examined: 0, passed: true, findings: [finding] }));
}

// Dépendances déclarées par un package.json, de chaque sorte que npm
// installe : `dependencies`, `devDependencies`, `optionalDependencies` et
// `peerDependencies`.
export function declaredDependencies(packageJson: unknown): string[] {
  if (packageJson === null || typeof packageJson !== "object" || Array.isArray(packageJson)) return [];
  const fields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;
  return [...new Set(fields.flatMap((field) => {
    const value = (packageJson as Record<string, unknown>)[field];
    return value !== null && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
  }))];
}

const NO_VALUES = { packages: 0, advisories: 0, affectedPackages: 0, prodOnly: 0 };

// Les six résultats d'un package.json lu sans lock : `failed` s'il déclare
// des dépendances (décision de Karim du 01/12), sinon `passed`.
export function unlockedResults(dependencies: readonly string[]): GateResult[] {
  const finding =
    dependencies.length === 0
      ? "aucune dépendance déclarée, pas de package-lock.json"
      : `dépendances non verrouillées : package.json en déclare ${dependencies.length} (${dependencies.join(", ")}), sans package-lock.json`;
  return AUDIT_CATEGORIES.map((category) =>
    judged({ gate: GATE, name: resultName(category), examined: 1, passed: dependencies.length === 0, findings: [finding], values: { ...NO_VALUES, unlockedDependencies: dependencies.length } }),
  );
}

// Dépendances que `npm ci` installe toujours (ni optionnelles ni pairs) :
// `dependencies` et `devDependencies`.
function installedKinds(packageJson: unknown): string[] {
  return declaredDependencies(packageJson === null || typeof packageJson !== "object" || Array.isArray(packageJson) ? {} : { dependencies: (packageJson as Record<string, unknown>).dependencies, devDependencies: (packageJson as Record<string, unknown>).devDependencies });
}

// Les six résultats d'un package.json qui déclare des dépendances alors que
// rien n'a été installé : jamais réussis, rien n'ayant été vu (revue séparée
// de la PR #177).
function notInstalledResults(dependencies: readonly string[]): GateResult[] {
  const finding = `dépendances déclarées mais non installées : package.json en déclare ${dependencies.length} (${dependencies.join(", ")}), aucun paquet installé`;
  return AUDIT_CATEGORIES.map((category) => judged({ gate: GATE, name: resultName(category), examined: 1, passed: false, findings: [finding], values: { ...NO_VALUES, unlockedDependencies: dependencies.length } }));
}

// Fichier ordinaire du dossier remis, ou rien (absent, lien, dossier).
async function regularFile(path: string): Promise<boolean> {
  const stats = await lstat(path).catch(() => undefined);
  return stats?.isFile() === true;
}

// Dossier de la base : `MB_OSV_DB_DIR`, ou `.osv-db/` à la racine du dépôt.
// Toujours absolu : `docker run --volume` prendrait un chemin relatif sans
// `./` pour un volume nommé (revue séparée de la PR #177). Vide, il est ignoré.
export function osvDbDir(): string {
  const dir = process.env.MB_OSV_DB_DIR;
  return dir === undefined || dir === "" ? join(ROOT, ".osv-db") : resolve(dir);
}

// Paquet installé par l'étape `fetch` : son chemin dans l'arbre, et le nom et
// la version de son propre package.json, c'est-à-dire du contenu de
// l'archive installée, quoi que dise le lock.
export interface InstalledPackage {
  path: string;
  name: string;
  version: string;
  // Marqué `dev` par le lock caché de npm (`node_modules/.package-lock.json`).
  dev: boolean;
}

// Lit l'arbre que `npm ci --ignore-scripts` a installé dans le dossier
// `fetch` de la construction (runner/build.ts), où aucun code du candidat n'a
// tourné (décision de Karim du 01/12, revue séparée de la PR #177). Chaque
// dossier de paquet sous un `node_modules/` (portées `@x/` comprises), de
// proche en proche ; les liens symboliques (dépendances locales `file:`) sont
// suivis s'ils restent dans le dossier `fetch`, une seule fois chacun. Un
// paquet sans package.json lisible (nom et version), ou un lien qui sort du
// dossier ou ne mène nulle part, est cité dans `unreadable`.
export async function readInstalledTree(fetchedDir: string): Promise<{ packages: InstalledPackage[]; unreadable: string[] }> {
  const root = await realpath(fetchedDir);
  const packages: InstalledPackage[] = [];
  const unreadable: string[] = [];
  const hidden = await readFile(join(root, "node_modules", ".package-lock.json"), "utf8")
    .then((text) => (JSON.parse(text) as { packages?: Record<string, { dev?: unknown }> }).packages ?? {})
    .catch(() => ({}) as Record<string, { dev?: unknown }>);
  const visited = new Set<string>();
  const names = async (dir: string) => (await readdir(join(root, dir)).catch(() => [] as string[])).filter((name) => !name.startsWith(".")).sort();
  const walk = async (modules: string): Promise<void> => {
    for (const name of await names(modules)) {
      if (name.startsWith("@")) for (const scoped of await names(`${modules}/${name}`)) await visit(`${modules}/${name}/${scoped}`);
      else await visit(`${modules}/${name}`);
    }
  };
  const visit = async (path: string): Promise<void> => {
    const real = await realpath(join(root, path)).catch(() => undefined);
    if (real === undefined) return void unreadable.push(`${path} : lien rompu`);
    if (real !== root && !real.startsWith(root + sep)) return void unreadable.push(`${path} : lien hors de l'arbre installé`);
    if (!(await stat(real)).isDirectory()) return;
    const manifest = await readFile(join(real, "package.json"), "utf8")
      .then((text) => JSON.parse(text) as { name?: unknown; version?: unknown })
      .catch(() => undefined);
    if (typeof manifest?.name !== "string" || typeof manifest.version !== "string") return void unreadable.push(`${path} : package.json illisible`);
    packages.push({ path, name: manifest.name, version: manifest.version, dev: hidden[path]?.dev === true });
    if (visited.has(real)) return;
    visited.add(real);
    await walk(`${path}/node_modules`);
  };
  await walk("node_modules");
  return { packages: packages.sort((a, b) => (a.path < b.path ? -1 : 1)), unreadable: unreadable.sort() };
}

// Lock de synthèse de l'arbre installé, pour osv-scanner : chaque paquet sous
// son chemin, avec son vrai nom (`name`, qu'osv-scanner lit avant le chemin)
// et sa vraie version, résolu sur le registre public. osv-scanner 2.7.1
// n'associe aucun avis à un paquet `source=LOCAL` (lien, `file:`) : l'URL du
// registre l'en empêche (sonde de la revue séparée de la PR #177).
export function synthesizedLock(packages: readonly InstalledPackage[]): { name: string; lockfileVersion: 3; requires: true; packages: Record<string, Record<string, unknown>> } {
  const entries: Record<string, Record<string, unknown>> = { "": { name: "installed-tree" } };
  for (const { path, name, version, dev } of packages) {
    const basename = name.slice(name.lastIndexOf("/") + 1);
    entries[path] = { name, version, resolved: `${NPM_REGISTRY}${name}/-/${basename}-${version}.tgz`, ...(dev ? { dev: true } : {}) };
  }
  return { name: "installed-tree", lockfileVersion: 3, requires: true, packages: entries };
}

// Préparation : la base figée, présente avec son empreinte, et l'image
// d'osv-scanner, tirée si elle manque. Aucun fichier du candidat n'est lu.
export async function prepareAudit(context: GateContext): Promise<string> {
  const dir = osvDbDir();
  const problem = await verifyOsvDb(osvDbFile(dir), OSV_DB);
  if (problem !== undefined) throw new ToolMissing(`${problem}; run npm run osv-db`);
  const present = await spawnCommand("docker", ["image", "inspect", "--format", "{{.Id}}", OSV_SCANNER_IMAGE], { allowFailure: true, abort: context.signal });
  if (present.code !== 0) {
    const pull = await spawnCommand("docker", ["pull", "--quiet", OSV_SCANNER_IMAGE], { allowFailure: true, abort: context.signal, timeoutMs: DOCKER_TIMEOUTS.gateContainer });
    if (pull.code !== 0) throw new ToolMissing(`docker pull of ${OSV_SCANNER_IMAGE} failed with code ${pull.code}: ${`${pull.stderr}${pull.stdout}`.trim().slice(-1000)}`);
  }
  return dir;
}

// Lance osv-scanner sur une copie du seul lock, sans réseau.
export async function runOsvScanner(context: GateContext, dbDir: string, lock: string): Promise<OsvRun> {
  const work = await mkdtemp(join(tmpdir(), "mb-gate-audit-"));
  try {
    await mkdir(join(work, "lock"));
    await mkdir(join(work, "out"));
    await copyFile(lock, join(work, "lock", "package-lock.json"));
    const args = ["scan", "source", "--offline", "--format", "json", "--all-packages", "--all-vulns", "--output-file", "/out/osv-scanner.json", "--lockfile", "/lock/package-lock.json"];
    const { runtime } = context;
    const run = await runContainer(
      `migrabench-gate-audit-${randomUUID()}`,
      [
        "--user",
        dockerUser(runtime.user),
        "--memory",
        String(runtime.memoryBytes),
        "--memory-swap",
        String(runtime.memoryBytes),
        "--cpus",
        String(runtime.cpus),
        "--network",
        "none",
        "--env",
        "OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db",
        "--volume",
        `${dbDir}:/db:ro`,
        "--volume",
        `${join(work, "lock")}:/lock:ro`,
        "--volume",
        `${join(work, "out")}:/out`,
        OSV_SCANNER_IMAGE,
        ...args,
      ],
      context.signal,
    );
    const output = await readFile(join(work, "out", "osv-scanner.json"), "utf8").then(
      (text) => JSON.parse(text) as unknown,
      () => null,
    );
    return { args, code: run.code, stdout: run.stdout, stderr: run.stderr, output };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export const auditGate: Gate<string> = {
  name: GATE,
  group: "files",
  results: Object.fromEntries(AUDIT_CATEGORIES.map((category) => [resultName(category), "judged"])),
  timeoutMs: AUDIT_TIMEOUT_MS,
  tools: () => ({ "osv-scanner": OSV_SCANNER_VERSION, "osv-npm": `${OSV_DB.date} ${cited(OSV_DB.sha256)}` }),
  prepare: prepareAudit,
  examine: async (context, dbDir) => {
    const packageJson = join(context.candidateDir, "package.json");
    if (!(await regularFile(packageJson))) return notEvaluable("pas de package.json à la racine");
    const manifest = await readFile(packageJson, "utf8")
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => undefined);
    // Sans lock (ni package-lock.json ni npm-shrinkwrap.json), le package.json
    // dit s'il y avait des dépendances à verrouiller.
    const locked = (await regularFile(join(context.candidateDir, "package-lock.json"))) || (await regularFile(join(context.candidateDir, "npm-shrinkwrap.json")));
    if (!locked) return unlockedResults(manifest === undefined ? ["(package.json illisible)"] : declaredDependencies(manifest));
    // L'arbre que npm a vraiment installé, quoi que dise le lock remis.
    const tree = await readInstalledTree(context.fetchedDir);
    if (tree.packages.length === 0) {
      const required = installedKinds(manifest);
      if (required.length > 0) return notInstalledResults(required);
      return auditResults({ packages: 0, advisories: [] }, {}, tree.unreadable);
    }
    const work = await mkdtemp(join(tmpdir(), "mb-gate-audit-lock-"));
    try {
      const lock = join(work, "package-lock.json");
      const synthesized = `${JSON.stringify(synthesizedLock(tree.packages), null, 2)}\n`;
      await writeFile(lock, synthesized);
      const run = await runOsvScanner(context, dbDir, lock);
      const [lockPath, lockDigest] = await saveGateRaw(context.rawDir, GATE, "installed-lock.json", synthesized);
      const [path, digest] = await saveGateRaw(context.rawDir, GATE, "run.json", `${JSON.stringify(run, null, 2)}\n`);
      return auditResults(readOsvRun(run), { [lockPath]: lockDigest, [path]: digest, [OSV_DB_RAW_KEY]: cited(OSV_DB.sha256) }, tree.unreadable);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
};
