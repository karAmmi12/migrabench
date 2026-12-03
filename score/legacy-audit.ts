// Mesure des dépendances Maven du legacy (spec de l'étape 5, « Audit Maven du
// legacy », ADR 0009 et 0011, #201 ; revue de conception validée par Karim le
// 03/12 sur l'issue) :
//
// - la liste des dépendances est celle de `mvn dependency:list` (portées
//   `compile` et `runtime`) dans l'étape de construction du legacy, et ses
//   jars sont exactement ceux de `WEB-INF/lib` (points 1 et 2). Un `pom.xml`
//   seul, hors ligne, ne donne pas les dépendances transitives ;
// - `osv-scanner` hors ligne, sans réseau, lit un `pom.xml` de synthèse qui
//   les déclare toutes en directes, contre la base OSV Maven figée
//   (score/maven/db.json) ;
// - un avis est un groupe d'alias sur un paquet, classé par la fonction de la
//   porte d'audit (point 4) ;
// - un scan arrêté, une base non chargée ou des paquets lus qui ne sont pas
//   les dépendances déclarées ne donnent aucune mesure (point 9).
//
// Le résultat est versionné sous results/legacy-audit/<identifiant>/ :
// legacy-audit.json, le pom.xml de synthèse et run.json, la sortie
// d'osv-scanner. Son contrôle recalcule les avis depuis run.json : aucun
// compte n'est cru sur parole.
//
// Fonctions pures, sur des textes déjà lus ou produits : le lancement de
// Maven et d'osv-scanner est dans scripts/legacy-audit-run.ts.
import { type Advisory, AUDIT_CATEGORIES, type AuditCategory, type OsvRun, readOsvRun } from "../gates/audit.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { ScoreError } from "./input.ts";

export const LEGACY_AUDIT_FORMAT = "legacy-audit/1";
export const LEGACY_POM = "fixtures/legacy-app/pom.xml";
export const DEPENDENCY_LIST = "score/maven/legacy-dependencies.txt";
// Chemin de la base dans le dossier monté sous /db, là où osv-scanner la
// cherche, et la ligne qu'il écrit quand il l'a chargée (osv-scanner 2.7.1,
// relevée sur une vraie exécution, tests/fixtures/probe201-7bccdfa/).
export const MAVEN_DB_PATH = "osv-scalibr/Maven/all.zip";
const LOADED = `Loaded Maven local db from /db/${MAVEN_DB_PATH}`;

export interface MavenDependency {
  groupId: string;
  artifactId: string;
  version: string;
  scope: "compile" | "runtime";
}

export type CategoryCounts = Record<AuditCategory, number>;

export interface MavenDatabase {
  release: string;
  size: number;
  sha256: string;
  // Plus grand champ `modified` de ses avis.
  date: string;
}

export interface LegacyAudit {
  format: typeof LEGACY_AUDIT_FORMAT;
  measureId: string;
  measuredAt: string;
  benchCommit: string;
  worktree: "clean";
  legacyPom: { file: typeof LEGACY_POM; sha256: string };
  dependencyList: { file: typeof DEPENDENCY_LIST; sha256: string };
  dependencies: MavenDependency[];
  // Jars de `WEB-INF/lib` du WAR construit avec la liste.
  warJars: string[];
  scanner: { version: string; image: string };
  database: MavenDatabase;
  // Empreintes du pom.xml de synthèse et de run.json, à côté du fichier.
  scan: { pom: string; run: string };
  packages: number;
  counts: CategoryCounts;
  advisories: Advisory[];
}

// Une mesure versionnée : les textes de ses trois fichiers.
export interface VersionedLegacyAudit {
  // Chemin de legacy-audit.json depuis la racine du dépôt.
  path: string;
  text: string;
  pom: string;
  run: string;
}

const SHA256 = /^(sha256:)?[0-9a-f]{64}$/;
const PINNED = /@sha256:[0-9a-f]{64}$/;

const COORDINATE = /^([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+):jar:([A-Za-z0-9_.-]+):(compile|runtime)$/;
// Ligne d'en-tête du fichier qu'écrit `mvn dependency:list -DoutputFile`.
const HEADER = "The following files have been resolved:";

// Liste des dépendances, depuis la sortie de `mvn dependency:list` ou depuis
// sa copie versionnée. Toute autre forme de ligne (classificateur, autre
// empaquetage ou portée) est refusée : le jar ne serait plus reconnu.
export function parseDependencyList(text: string): MavenDependency[] {
  const lines = text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && line !== HEADER);
  if (lines.length === 0) throw new ScoreError("The dependency list is empty");
  const dependencies = lines.map((line) => {
    const match = COORDINATE.exec(line);
    if (match === null) throw new ScoreError(`Line of the dependency list that is not groupId:artifactId:jar:version:compile|runtime: ${line}`);
    const [, groupId, artifactId, version, scope] = match as unknown as [string, string, string, string, MavenDependency["scope"]];
    return { groupId, artifactId, version, scope };
  });
  const names = dependencies.map(({ groupId, artifactId }) => `${groupId}:${artifactId}`);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) throw new ScoreError(`The dependency list holds ${twice} twice`);
  return dependencies;
}

// Copie versionnée de la liste : une coordonnée par ligne, triées.
export function formatDependencyList(dependencies: readonly MavenDependency[]): string {
  return `${dependencies.map(({ groupId, artifactId, version, scope }) => `${groupId}:${artifactId}:jar:${version}:${scope}`).sort().join("\n")}\n`;
}

const JAR = /^WEB-INF\/lib\/([^/]+\.jar)$/;

// Jars de `WEB-INF/lib` dans la sortie de `jar tf` sur le WAR.
export function parseWarJars(listing: string): string[] {
  return listing.split("\n").flatMap((line) => JAR.exec(line.trim())?.[1] ?? []).sort();
}

// Pourquoi la liste ne décrit pas le WAR, ou rien : ses
// `artifactId-version.jar` sont exactement les jars de `WEB-INF/lib`.
export function jarsProblem(dependencies: readonly MavenDependency[], jars: readonly string[]): string | undefined {
  const declared = dependencies.map(({ artifactId, version }) => `${artifactId}-${version}.jar`).sort();
  const held = [...jars].sort();
  if (JSON.stringify(declared) === JSON.stringify(held)) return undefined;
  const missing = held.filter((jar) => !declared.includes(jar));
  const extra = declared.filter((jar) => !held.includes(jar));
  return `The dependency list is not the jars of WEB-INF/lib: not declared ${missing.join(", ") || "none"}; declared without a jar ${extra.join(", ") || "none"}`;
}

// `pom.xml` de synthèse : chaque dépendance déclarée en directe, sans parent.
// Les coordonnées sont celles que `parseDependencyList` accepte : rien à
// échapper.
export function legacyPom(dependencies: readonly MavenDependency[]): string {
  const entries = dependencies.map(({ groupId, artifactId, version }) => `    <dependency><groupId>${groupId}</groupId><artifactId>${artifactId}</artifactId><version>${version}</version></dependency>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<project xmlns="http://maven.apache.org/POM/4.0.0">', "  <modelVersion>4.0.0</modelVersion>", "  <groupId>fr.migrabench</groupId>", "  <artifactId>legacy-war-jars</artifactId>", "  <version>1</version>", "  <dependencies>", ...entries, "  </dependencies>", "</project>", ""].join("\n");
}

// Avis du legacy lus dans une exécution d'osv-scanner, refusée si elle n'a pas
// tourné hors ligne, si elle n'a pas chargé la base, ou si ses paquets ne sont
// pas les dépendances déclarées.
export function readLegacyScan(dependencies: readonly MavenDependency[], run: OsvRun): Advisory[] {
  if (!run.args.includes("--offline")) throw new ScoreError("The scan of the legacy did not run with --offline");
  if (!run.stderr.includes(LOADED)) throw new ScoreError(`The scan of the legacy did not load the Maven database (code ${run.code}): ${run.stderr.trim().slice(-1000)}`);
  const reading = readOsvRun(run);
  const results = (run.output as { results?: { packages?: { package?: { name?: string; version?: string } }[] }[] }).results ?? [];
  const read = new Set(results.flatMap((result) => result.packages ?? []).map((entry) => `${entry.package?.name}@${entry.package?.version}`));
  const declared = new Set(dependencies.map(({ groupId, artifactId, version }) => `${groupId}:${artifactId}@${version}`));
  const missing = [...declared].filter((name) => !read.has(name));
  const extra = [...read].filter((name) => !declared.has(name));
  if (missing.length > 0 || extra.length > 0 || reading.packages !== dependencies.length) {
    throw new ScoreError(`The packages read by the scan are not the declared dependencies: not read ${missing.join(", ") || "none"}; not declared ${extra.join(", ") || "none"}`);
  }
  return reading.advisories;
}

export function countByCategory(advisories: readonly Advisory[]): CategoryCounts {
  return Object.fromEntries(AUDIT_CATEGORIES.map((category) => [category, advisories.filter(({ severity }) => severity === category).length])) as CategoryCounts;
}

export interface LegacyAuditInput {
  measureId: string;
  measuredAt: string;
  benchCommit: string;
  legacyPomSha256: string;
  dependencyListSha256: string;
  dependencies: MavenDependency[];
  warJars: string[];
  scanner: LegacyAudit["scanner"];
  database: MavenDatabase;
  pom: string;
  // run.json, tel qu'il est écrit.
  run: string;
}

// legacy-audit.json d'une mesure, refusée comme à son contrôle.
export function buildLegacyAudit(input: LegacyAuditInput): LegacyAudit {
  const problem = jarsProblem(input.dependencies, input.warJars);
  if (problem !== undefined) throw new ScoreError(problem);
  const advisories = readLegacyScan(input.dependencies, JSON.parse(input.run) as OsvRun);
  return {
    format: LEGACY_AUDIT_FORMAT,
    measureId: input.measureId,
    measuredAt: input.measuredAt,
    benchCommit: input.benchCommit,
    worktree: "clean",
    legacyPom: { file: LEGACY_POM, sha256: input.legacyPomSha256 },
    dependencyList: { file: DEPENDENCY_LIST, sha256: input.dependencyListSha256 },
    dependencies: input.dependencies,
    warJars: input.warJars,
    scanner: input.scanner,
    database: input.database,
    scan: { pom: cited(sha256(input.pom)), run: cited(sha256(input.run)) },
    packages: input.dependencies.length,
    counts: countByCategory(advisories),
    advisories,
  };
}

// Contrôle une mesure versionnée du legacy et la rend. Tout écart est une
// erreur du score (point 9), jamais un audit sans référence.
export function checkLegacyAudit({ path, text, pom, run }: VersionedLegacyAudit): LegacyAudit {
  const refuse = (reason: string): never => {
    throw new ScoreError(`Legacy audit ${path}: ${reason}`);
  };
  const parse = <T>(value: string, file: string): T => {
    try {
      return JSON.parse(value) as T;
    } catch {
      return refuse(`${file} is not JSON`);
    }
  };
  const audit = parse<LegacyAudit>(text, path);
  if (audit.format !== LEGACY_AUDIT_FORMAT) refuse(`format ${String(audit.format)}, where ${LEGACY_AUDIT_FORMAT} is expected`);
  if (audit.worktree !== "clean") refuse(`worktree ${String(audit.worktree)}`);
  if (!/^[0-9a-f]{40}$/.test(audit.benchCommit)) refuse(`no full bench commit (${String(audit.benchCommit)})`);
  if (!/^[0-9a-f]{64}$/.test(audit.database?.sha256 ?? "") || Number.isNaN(Date.parse(audit.database?.date ?? "")) || !audit.database.release) refuse("the database is not named by its release, sha256 and date");
  if (!SHA256.test(audit.legacyPom?.sha256 ?? "")) refuse("no digest of the legacy pom.xml");
  if (!audit.scanner?.version || !PINNED.test(audit.scanner?.image ?? "")) refuse("the scanner is not named by its version and an image pinned by digest");
  if (!(audit.dependencies?.length > 0)) refuse("no dependency");
  if (audit.dependencyList?.sha256 !== cited(sha256(formatDependencyList(audit.dependencies)))) refuse("the digest of the dependency list is not the one of its dependencies");
  const jars = jarsProblem(audit.dependencies, audit.warJars);
  if (jars !== undefined) refuse(jars);
  if (cited(sha256(pom)) !== audit.scan.pom) refuse(`pom.xml does not have the cited digest ${audit.scan.pom}`);
  if (pom !== legacyPom(audit.dependencies)) refuse("pom.xml is not the one of its dependencies");
  if (cited(sha256(run)) !== audit.scan.run) refuse(`run.json does not have the cited digest ${audit.scan.run}`);
  const advisories = readLegacyScan(audit.dependencies, parse(run, "run.json"));
  if (audit.packages !== audit.dependencies.length) refuse(`${audit.packages} packages declared, ${audit.dependencies.length} dependencies`);
  if (JSON.stringify(audit.advisories) !== JSON.stringify(advisories)) refuse("its advisories are not those of run.json");
  const counts = countByCategory(advisories);
  if (AUDIT_CATEGORIES.some((category) => audit.counts[category] !== counts[category])) refuse("its counts are not those of its advisories");
  return audit;
}
