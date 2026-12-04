// `migrabench measure --counted` de bout en bout (#73), lancé dans une copie
// du banc : un dépôt temporaire dont `origin` est un dépôt nu local. Le
// `git fetch` reste sur la machine, sans réseau et sans toucher aux
// références du dépôt du banc. Un faux `docker` note chaque appel, et le
// verrou du banc est pris dans un XDG_STATE_HOME temporaire.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { calibrationInputs } from "../../runner/calibration-inputs.ts";
import { ROOT } from "../../shared/root.ts";

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV }).trim();
}

// Étalonnage de CI versionné avant #113, sans entrées.
const VERSIONED = "results/calibration/20261202T032221Z-5e25353-ci46801879667.1-1.json";

// Copie du banc tel qu'il est dans l'arbre de travail (fichiers suivis et
// nouveaux fichiers non ignorés), publiée sur un `origin` local. De
// results/calibration/, VERSIONED seul : un étalonnage versionné plus tard ne
// doit pas changer celui que ces tests voient choisi.
function publishedCopy(): string {
  const base = mkdtempSync(join(tmpdir(), "mb-counted-measure-"));
  const copy = join(base, "bench");
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((file) => file !== "" && existsSync(join(ROOT, file)) && (!file.startsWith("results/calibration/") || file === VERSIONED));
  for (const file of files) {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    copyFileSync(join(ROOT, file), join(copy, file));
  }
  // Ignorés par Git : ils ne rendent pas l'arbre modifié.
  symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
  copyFileSync(join(ROOT, ".env"), join(copy, ".env"));
  const origin = join(base, "origin.git");
  git(base, "init", "-q", "--bare", "--initial-branch=main", origin);
  git(copy, "init", "-q", "--initial-branch=main");
  git(copy, "add", "-A");
  git(copy, "commit", "-q", "-m", "bench");
  git(copy, "remote", "add", "origin", origin);
  git(copy, "push", "-q", "origin", "main");
  return copy;
}

const VALID = "results/calibration/20261203T000000Z-0000000-ci1.1-1.json";

// Publie dans la copie un étalonnage valable pour elle : le vrai
// enregistrement de VERSIONED, plus récent, avec les entrées que le banc
// calcule sur la copie et la plateforme de construction donnée.
async function publishValidCalibration(copy: string, arch = "amd64"): Promise<void> {
  const record = JSON.parse(readFileSync(join(copy, VERSIONED), "utf8"));
  record.calibratedAt = "2026-12-03T00:00:00.000Z";
  record.environment.calibrationInputs = await calibrationInputs(copy);
  record.environment.buildPlatform = { os: "linux", arch };
  writeFileSync(join(copy, VALID), JSON.stringify(record, null, 2));
  publish(copy, "valid calibration");
}

function publish(copy: string, message: string): void {
  git(copy, "add", "-A");
  git(copy, "commit", "-q", "-m", message);
  git(copy, "push", "-q", "origin", "main");
}

// Faux `docker` qui échoue à tout appel ; avec `platform`, il construit
// l'image d'exécution pour rien, donne sa plateforme et un nombre de CPU.
function fakeDocker(platform?: string): { dir: string; log: string } {
  const dir = mkdtempSync(join(tmpdir(), "mb-docker-stub-"));
  const log = join(dir, "calls.log");
  const answers =
    platform === undefined
      ? ""
      : `case "$*" in
  "build "*) exit 0 ;;
  "info "*) echo 8; exit 0 ;;
  "image inspect --format {{.Os}} {{.Architecture}} "*) echo "${platform}"; exit 0 ;;
  "image inspect "*migrabench-runtime) echo "sha256:${"r".repeat(64)}"; exit 0 ;;
esac
`;
  writeFileSync(join(dir, "docker"), `#!/bin/sh\necho "$*" >> "${log}"\n${answers}echo "docker stub" >&2\nexit 97\n`);
  chmodSync(join(dir, "docker"), 0o755);
  return { dir, log };
}

function measure(copy: string, args: readonly string[], env: Record<string, string> = {}, platform?: string) {
  const docker = fakeDocker(platform);
  const state = mkdtempSync(join(tmpdir(), "mb-state-"));
  // Hors CI par défaut, quel que soit l'environnement du test : #97.
  const { ORACLE_SALT: _salt, GITHUB_ACTIONS: _ci, ...inherited } = process.env;
  const { status, stderr } = spawnSync(process.execPath, ["runner/cli.ts", "measure", "--counted", "--candidate", "fixtures/reference-candidate", ...args], {
    cwd: copy,
    env: { ...inherited, PATH: `${docker.dir}:${process.env.PATH}`, XDG_STATE_HOME: state, ...env },
    encoding: "utf8",
  });
  const dockerCalls = existsSync(docker.log) ? readFileSync(docker.log, "utf8").trim().split("\n") : [];
  return { status, stderr, dockerCalls, lockDir: join(state, "migrabench") };
}

function entries(copy: string, dir: string): string[] {
  return existsSync(join(copy, dir)) ? readdirSync(join(copy, dir)) : [];
}

// Entrées apparues dans `dir` depuis `before` : la copie du banc contient déjà
// les mesures comptées versionnées dans results/counted/ (#74).
function added(copy: string, dir: string, before: readonly string[]): string[] {
  return entries(copy, dir).filter((entry) => !before.includes(entry));
}

describe("migrabench measure --counted", { timeout: 60_000 }, () => {
  it("is refused with exit code 4, naming every missing condition, writing nothing and leaving the stack and the bench lock alone", () => {
    const copy = publishedCopy();
    // Sans étalonnage versionné, dans un commit que origin/main n'a pas.
    git(copy, "rm", "-q", "-r", "results/calibration");
    git(copy, "commit", "-q", "-m", "no calibration");
    writeFileSync(join(copy, "untracked.txt"), "modified worktree");
    const versioned = entries(copy, "results/counted");

    const result = measure(copy, ["--timeout-cap-ms", "5000"], { ORACLE_SALT: "imposed" });

    expect(result.status).toBe(4);
    expect(result.stderr).toContain("refused-counted: a measure planned to count must start from a published state; missing conditions:");
    for (const condition of [
      "the worktree is modified",
      "HEAD is not reachable from origin/main",
      "the salt is imposed (ORACLE_SALT)",
      "a timeout cap is imposed (--timeout-cap-ms)",
      "no calibration result is versioned in results/calibration/",
      "the run is not a CI run (GITHUB_ACTIONS is not true)",
    ]) {
      expect(result.stderr).toContain(`  - ${condition}`);
    }
    expect(result.dockerCalls).toEqual([]);
    expect(existsSync(result.lockDir)).toBe(false);
    expect([...entries(copy, "results/diagnostic"), ...added(copy, "results/counted", versioned), ...entries(copy, ".oracle-artifacts")]).toEqual([]);
  });

  // #113, cas 5 et 6 : les étalonnages versionnés avant #113 ne déclarent pas
  // leurs entrées.
  it("is refused under a calibration without inputs, writing nothing", () => {
    const copy = publishedCopy();
    const versioned = entries(copy, "results/counted");

    const result = measure(copy, [], { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "45630451023", GITHUB_RUN_ATTEMPT: "1" });

    expect(result.status).toBe(4);
    expect(result.stderr).toContain(`  - the calibration is stale: ${VERSIONED}: it records no calibration inputs`);
    expect(result.dockerCalls).toEqual([]);
    expect(added(copy, "results/counted", versioned)).toEqual([]);
  });

  it("is refused once a file of the calibration inputs changed, naming it", async () => {
    const copy = publishedCopy();
    await publishValidCalibration(copy);
    appendFileSync(join(copy, "gates/role.ts"), "// changed since the calibration\n");
    publish(copy, "change a gate");

    const result = measure(copy, [], { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "45630451023", GITHUB_RUN_ATTEMPT: "1" });

    expect(result.status).toBe(4);
    expect(result.stderr).toContain(`  - the calibration is stale: ${VALID}: its inputs differ from this copy: gates/role.ts`);
  });

  // Cas 4 : la plateforme de construction ne se connaît qu'avec l'image
  // d'exécution, en préparation, avant tout code du candidat.
  it("is invalid, calibration-stale, from the preparation, on another build platform than the calibration", async () => {
    const copy = publishedCopy();
    await publishValidCalibration(copy);
    const versioned = entries(copy, "results/counted");

    const result = measure(copy, [], { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "45630451023", GITHUB_RUN_ATTEMPT: "1" }, "linux arm64");

    expect(result.status).toBe(3);
    const [written] = added(copy, "results/counted", versioned);
    const record = JSON.parse(readFileSync(join(copy, "results/counted", written!, "measure.json"), "utf8"));
    expect(record.verdict).toMatchObject({ category: "invalid", reason: "calibration-stale", evidence: `${VALID}: its build platform is linux/amd64, the one of this measure is linux/arm64` });
    expect(record.phases.map(({ name, outcome }: { name: string; outcome: string }) => `${name}:${outcome}`).slice(0, 3)).toEqual(["preparation:calibration-stale", "contract:not-run", "build:not-run"]);
    expect(record.environment.limits.calibration).toMatchObject({ file: VALID, valid: false });
    // #89 : la provenance dit les CPU vus par Docker (le faux en rend 8), à
    // côté des limites appliquées : on vérifie qu'elles tenaient sur la machine.
    expect(record.environment.machineCpus).toBe(8);
    expect(record.environment.limits).toMatchObject({ buildCpus: expect.any(Number), start: { cpus: expect.any(Number) } });
    expect(result.dockerCalls.filter((call) => /^(run|compose|create|start) /.test(call))).toEqual([]);
  });

  it("starts from a published state and writes its directory under results/counted/, not results/diagnostic/", async () => {
    const copy = publishedCopy();
    await publishValidCalibration(copy);
    const versioned = entries(copy, "results/counted");

    const result = measure(copy, [], { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "45630451023", GITHUB_RUN_ATTEMPT: "1" });

    // Le faux `docker` arrête la mesure à la construction de l'image d'exécution.
    expect(result.stderr).not.toContain("refused-counted");
    expect(result.dockerCalls[0]).toMatch(/^build /);
    expect(added(copy, "results/counted", versioned)).toEqual([expect.stringMatching(/-reference-candidate-ci45630451023\.1-1$/)]);
    expect(entries(copy, "results/diagnostic")).toEqual([]);
  });
});
