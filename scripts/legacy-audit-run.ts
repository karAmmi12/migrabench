// Les deux lancements de la mesure Maven du legacy (#201, score/legacy-audit.ts)
// : la liste des dépendances et les jars du WAR, par Maven dans l'étape de
// construction du legacy ; le scan hors ligne d'un pom.xml de synthèse, par
// l'image d'osv-scanner de la porte d'audit, sans réseau. Partagés par
// `npm run legacy-audit` et le test sur la pile qui relance le scan.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OSV_SCANNER_IMAGE, type OsvRun } from "../gates/audit.ts";
import { runContainer } from "../gates/tsc.ts";
import { containerUser, dockerUser } from "../runner/container-user.ts";
import { legacyPom, MAVEN_DB_PATH, type MavenDatabase, type MavenDependency } from "../score/legacy-audit.ts";
import { DOCKER_TIMEOUTS } from "../shared/docker-timeouts.ts";
import type { FrozenAsset } from "../shared/frozen-asset.ts";
import { spawnCommand } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";

// Base OSV Maven figée (score/maven/db.json) : asset d'une Release.
export const MAVEN_DB = JSON.parse(readFileSync(join(ROOT, "score", "maven", "db.json"), "utf8")) as MavenDatabase & FrozenAsset & { source: string };
export const MAVEN_DB_LABEL = "OSV Maven database";

export function mavenDbFile(dir: string): string {
  return join(dir, MAVEN_DB_PATH);
}

// Étape ajoutée au Dockerfile du legacy : la liste de Maven et les jars du WAR
// de la même construction. Le dépôt Maven est le cache de BuildKit que monte
// la construction (scripts/maven-cache.sh). CACHE_BUST force l'exécution.
const AUDIT_STAGES = `
FROM build AS legacy-audit
ARG CACHE_BUST
RUN --mount=type=cache,id=migrabench-maven-repository,target=/root/.m2/repository,sharing=locked \\
    mvn -B -q dependency:list -DincludeScope=runtime -Dsort=true -DoutputFile=/audit/dependencies.txt \\
 && jar tf target/ROOT.war > /audit/war.txt
FROM scratch
COPY --from=legacy-audit /audit /
`;

// Sortie de `mvn dependency:list` (portées compile et runtime) et de
// `jar tf target/ROOT.war`.
export async function listLegacyDependencies(): Promise<{ dependencies: string; war: string }> {
  const work = await mkdtemp(join(tmpdir(), "mb-legacy-audit-list-"));
  try {
    const dockerfile = join(work, "Dockerfile");
    await writeFile(dockerfile, `${await readFile(join(ROOT, "fixtures", "legacy-app", "Dockerfile"), "utf8")}${AUDIT_STAGES}`);
    const out = join(work, "out");
    await spawnCommand("docker", ["buildx", "build", "--file", dockerfile, "--build-arg", `CACHE_BUST=${randomUUID()}`, "--output", `type=local,dest=${out}`, ROOT], { timeoutMs: DOCKER_TIMEOUTS.legacyBuild });
    return { dependencies: await readFile(join(out, "dependencies.txt"), "utf8"), war: await readFile(join(out, "war.txt"), "utf8") };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// osv-scanner sur le pom.xml de synthèse, hors ligne et sans réseau.
export async function scanLegacy(dependencies: readonly MavenDependency[], dbDir: string): Promise<{ pom: string; run: OsvRun }> {
  const work = await mkdtemp(join(tmpdir(), "mb-legacy-audit-scan-"));
  try {
    await mkdir(join(work, "pom"));
    await mkdir(join(work, "out"));
    const pom = legacyPom(dependencies);
    await writeFile(join(work, "pom", "pom.xml"), pom);
    const args = ["scan", "source", "--offline", "--format", "json", "--all-packages", "--all-vulns", "--output-file", "/out/osv-scanner.json", "--lockfile", "/lock/pom.xml"];
    const user = dockerUser(containerUser(process.getuid?.(), process.getgid?.()));
    const run = await runContainer(
      `migrabench-legacy-audit-${randomUUID()}`,
      ["--user", user, "--network", "none", "--env", "OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY=/db", "--volume", `${dbDir}:/db:ro`, "--volume", `${join(work, "pom")}:/lock:ro`, "--volume", `${join(work, "out")}:/out`, OSV_SCANNER_IMAGE, ...args],
      new AbortController().signal,
    );
    const output = await readFile(join(work, "out", "osv-scanner.json"), "utf8").then(
      (text) => JSON.parse(text) as unknown,
      () => null,
    );
    return { pom, run: { args, code: run.code, stdout: run.stdout, stderr: run.stderr, output } };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
