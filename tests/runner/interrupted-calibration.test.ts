// Étalonnage interrompu (spec de l'étape 3, « Candidat d'étalonnage », #108) :
// sur SIGINT ou SIGTERM pendant `migrabench calibrate`, quel que soit le
// relevé ou l'étape, aucun résultat d'étalonnage n'est écrit (un étalonnage
// incomplet ne doit jamais pouvoir être appliqué à une mesure), les bruts
// gardent un `interrupted.json`, les conteneurs de la construction et le
// service `candidate` sont supprimés, le verrou du banc est libéré et le code
// de sortie est `3`.
//
// Un faux `docker` remplace Docker, comme dans
// tests/runner/interrupted-measure.test.ts : il rend pour les images de la
// pile le label de cette copie (images et conteneurs en cours), écrit les compteurs du cgroup que lit la
// construction (`--volume <dossier>:/usage`) et réussit tout appel qu'il ne
// connaît pas. Sur l'appel que nomme DOCKER_STUB_BLOCK, il signale qu'il est
// atteint (fichier témoin `reached-<PID du runner>`) puis attend la mort du
// runner, un signal, ou 3 secondes au plus. Sur l'appel que nomme
// DOCKER_STUB_HANG, il le signale (`hung-<PID du runner>`) puis reste suspendu
// 20 secondes au plus. Il échoue sur l'appel que nomme DOCKER_STUB_FAIL.
// Chaque appel est noté.
//
// Le verrou du banc est pris dans un XDG_STATE_HOME temporaire (#92).
import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { stackContextDigests } from "../../oracle/stack-images.ts";
import { CALIBRATION_DIR_FROM_ROOT, DIAGNOSTIC_DIR_FROM_ROOT, LOCAL_CALIBRATION_DIR_FROM_ROOT } from "../../runner/paths.ts";
import { acquireBenchLock } from "../../shared/bench-lock.ts";
import { ARTIFACTS_DIR_FROM_ROOT, ROOT } from "../../shared/root.ts";

const STATE_HOME = mkdtempSync(join(tmpdir(), "mb-state-"));
const LOCK = join(STATE_HOME, "migrabench", "bench-lock");
const STUBS = mkdtempSync(join(tmpdir(), "mb-calibrate-stub-"));
const CALLS = join(STUBS, "calls.log");

// Appels où le faux `docker` bloque : le conteneur de `fetch` (construction),
// le démarrage du service `candidate`, et le relevé de ses sorties avant son
// arrêt.
const BUILD = "run --name *-fetch *";
const START = "compose * up --detach --force-recreate --no-deps candidate";
const CLOSING = "compose * logs --no-color --timestamps candidate";

// Là où l'étalonnage écrit : ses bruts, son résultat (CI, hors CI) et ses
// mesures de diagnostic.
const WATCHED = [ARTIFACTS_DIR_FROM_ROOT, CALIBRATION_DIR_FROM_ROOT, LOCAL_CALIBRATION_DIR_FROM_ROOT, DIAGNOSTIC_DIR_FROM_ROOT];

function entries(): string[] {
  return WATCHED.flatMap((dir) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).map((name) => join(dir, name)) : []));
}

const before = entries();
const started: ChildProcess[] = [];

beforeAll(async () => {
  const digests = await stackContextDigests();
  if (digests.legacy !== digests.archive) throw new Error("The stack services no longer share their build context");
  const image = (service: "legacy" | "archive") =>
    `echo '{"image":"sha256:${"a".repeat(64)}","labels":{"org.migrabench.context-digest":"${digests[service]}"}}'; exit 0 ;;`;
  writeFileSync(
    join(STUBS, "docker"),
    `#!/bin/sh
echo "$*" >> "${CALLS}"
case "$*" in
  $DOCKER_STUB_FAIL) echo "docker stub: failed" >&2; exit 97 ;;
  $DOCKER_STUB_BLOCK)
    touch "${STUBS}/reached-$PPID"
    waited=0
    while kill -0 "$PPID" 2>/dev/null && [ $waited -lt 30 ]; do sleep 0.1; waited=$((waited + 1)); done
    exit 0 ;;
  $DOCKER_STUB_HANG)
    touch "${STUBS}/hung-$PPID"
    waited=0
    while kill -0 "$PPID" 2>/dev/null && [ $waited -lt 200 ]; do sleep 0.1; waited=$((waited + 1)); done
    exit 0 ;;
  "run --name "*)
    # Compteurs du cgroup que la construction lit dans le dossier monté sur /usage.
    for arg in "$@"; do
      case "$arg" in
        *:/usage) usage="\${arg%:/usage}"; echo 1000000 > "$usage/memory.peak"; printf 'usage_usec 1000\\n' > "$usage/cpu.stat" ;;
      esac
    done
    exit 0 ;;
  "info "*) echo 8 ;;
  "image inspect --format {{.Os}} {{.Architecture}} "*) echo "linux arm64" ;;
  "image inspect "*migrabench-runtime) echo "sha256:${"r".repeat(64)}" ;;
  "image inspect "*migrabench-legacy) ${image("legacy")}
  "image inspect "*migrabench-archive) ${image("archive")}
  "compose ps --quiet "*) echo "container-of-the-stack" ;;
  'inspect --format {"image":{{json .Image}}'*) ${image("legacy")}
  "inspect --format "*) echo "false 2026-11-24T21:00:00.000000000Z" ;;
esac
exit 0
`,
  );
  chmodSync(join(STUBS, "docker"), 0o755);
});

afterEach(async () => {
  await Promise.all(
    started.splice(0).map((child) => {
      if (child.exitCode !== null || child.signalCode !== null) return undefined;
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      return exited;
    }),
  );
});

afterAll(() => {
  for (const entry of entries()) if (!before.includes(entry)) rmSync(join(ROOT, entry), { recursive: true, force: true });
  rmSync(STATE_HOME, { recursive: true, force: true });
  rmSync(STUBS, { recursive: true, force: true });
});

interface Interruption {
  // Appel bloquant du faux `docker`.
  block: string;
  signal: NodeJS.Signals;
  // Appel où le faux `docker` reste suspendu.
  hang?: string;
  // Appel où le faux `docker` échoue.
  fail?: string;
  // Second signal, envoyé une fois l'appel suspendu atteint.
  second?: NodeJS.Signals;
}

// Lance `migrabench calibrate` (un relevé, un relevé sous charge) sous le faux
// `docker`, attend qu'il atteigne l'appel bloquant, puis l'interrompt par
// `signal`. Rend son code de sortie, sa sortie d'erreur, ses nouveaux fichiers,
// le dossier de ses bruts et les appels à Docker qui ont suivi le signal.
async function interruptedCalibration({ block, signal, hang = "", fail = "", second }: Interruption) {
  // Chaque étalonnage démarre dans une nouvelle seconde : son identifiant est
  // horodaté à la seconde.
  await new Promise((resolve) => setTimeout(resolve, 1_010 - (Date.now() % 1_000)));
  const seen = entries();
  rmSync(CALLS, { force: true });
  const { ORACLE_SALT: _oracleSalt, ...inherited } = process.env;
  const child = spawn(process.execPath, ["runner/cli.ts", "calibrate", "--readings", "1", "--under-load-readings", "1"], {
    cwd: ROOT,
    env: { ...inherited, PATH: `${STUBS}:${process.env.PATH}`, XDG_STATE_HOME: STATE_HOME, DOCKER_STUB_BLOCK: block, DOCKER_STUB_HANG: hang, DOCKER_STUB_FAIL: fail },
    stdio: ["ignore", "pipe", "pipe"],
  });
  started.push(child);
  let output = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString();
    stderr += chunk.toString();
  });
  const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
  const reach = async (file: string, call: string) => {
    for (let waited = 0; !existsSync(join(STUBS, `${file}-${child.pid}`)); waited += 50) {
      if (waited > 60_000) throw new Error(`The calibration did not reach ${call}: ${output}`);
      if (child.exitCode !== null) throw new Error(`The calibration exited with code ${child.exitCode} before ${call}: ${output}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await reach("reached", block);
  const callsBefore = readFileSync(CALLS, "utf8").trim().split("\n").length;
  const signalledAt = Date.now();
  child.kill(signal);
  let secondAt: number | undefined;
  if (second !== undefined) {
    await reach("hung", hang);
    secondAt = Date.now();
    child.kill(second);
  }
  const status = await exited;
  const exitedAt = Date.now();
  const written = entries().filter((entry) => !seen.includes(entry));
  const rawDirs = written.filter((entry) => entry.startsWith(`${ARTIFACTS_DIR_FROM_ROOT}/calibration-`));
  if (rawDirs.length !== 1) throw new Error(`Expected one calibration raw directory, found ${rawDirs.length} (exit code ${status}): ${output}`);
  const rawDir = join(ROOT, rawDirs[0]!);
  const interrupted = existsSync(join(rawDir, "interrupted.json")) ? JSON.parse(readFileSync(join(rawDir, "interrupted.json"), "utf8")) : undefined;
  const callsAfter = readFileSync(CALLS, "utf8").trim().split("\n").slice(callsBefore);
  return {
    status,
    stderr,
    written,
    rawDir,
    interrupted,
    callsAfter,
    exitDelays: { first: exitedAt - signalledAt, second: secondAt === undefined ? undefined : exitedAt - secondAt },
  };
}

// Aucun résultat d'étalonnage, ni versionné ni local : seuls les bruts, sous
// `.oracle-artifacts/`, ont été écrits.
function expectNoCalibrationResult(written: string[]) {
  expect(written.filter((entry) => entry.startsWith(CALIBRATION_DIR_FROM_ROOT) || entry.startsWith(LOCAL_CALIBRATION_DIR_FROM_ROOT))).toEqual([]);
}

// Le verrou du banc a été libéré, pas laissé orphelin : il se prend sans reprise.
function expectBenchLockReleased() {
  const lock = acquireBenchLock({ file: LOCK, tool: "calibrate" });
  expect(lock.ok && lock.takenOver).toBe(undefined);
  if (lock.ok) lock.release();
}

describe("interrupted calibration", { timeout: 60_000 }, () => {
  it("writes no result, keeps interrupted.json, removes the build containers and exits with code 3 when SIGINT arrives during the fetch of the first reading", async () => {
    const { status, stderr, written, rawDir, interrupted, callsAfter } = await interruptedCalibration({ block: BUILD, signal: "SIGINT" });

    expect(status).toBe(3);
    expect(stderr).toContain("interrupted: SIGINT during reading 1/1");
    expectNoCalibrationResult(written);
    expect(interrupted).toMatchObject({ signal: "SIGINT", stage: "build", reading: 1, readings: 1, completedReadings: 0, completedUnderLoadReadings: 0 });
    const id = rawDir.split("/").at(-1);
    expect(callsAfter).toContain(`rm --force migrabench-${id}-1-fetch migrabench-${id}-1-install migrabench-${id}-1-build`);
    expectBenchLockReleased();
  });

  it("does the same on SIGTERM while the candidate of a reading starts, the candidate service killed and removed, then a calibration starts right after", async () => {
    const { status, stderr, written, interrupted, callsAfter } = await interruptedCalibration({ block: START, signal: "SIGTERM" });

    expect(status).toBe(3);
    expect(stderr).toContain("interrupted: SIGTERM during reading 1/1");
    expectNoCalibrationResult(written);
    expect(interrupted).toMatchObject({ signal: "SIGTERM", stage: "start", reading: 1, completedReadings: 0 });
    expect(callsAfter.some((call) => call.endsWith("kill candidate"))).toBe(true);
    expect(callsAfter.some((call) => call.endsWith("rm --stop --force candidate"))).toBe(true);
    expectBenchLockReleased();

    // Le verrou est libre : l'étalonnage suivant démarre, sans refus ni reprise.
    const next = await interruptedCalibration({ block: BUILD, signal: "SIGINT" });
    expect(next.status).toBe(3);
    expect(next.stderr).not.toContain("refused-lock");
    expect(next.stderr).not.toContain("taken over");
  });

  // Annulation d'un job de GitHub Actions : SIGTERM 7 500 ms après SIGINT
  // (runner/interruption.ts). Le processus sort avant, même si le rangement
  // reste suspendu ; le candidat est supprimé une fois interrupted.json écrit.
  it("exits before GitHub's SIGTERM when the cleanup hangs, interrupted.json already written, then removes the candidate", async () => {
    const { status, interrupted, callsAfter, exitDelays } = await interruptedCalibration({ block: START, signal: "SIGINT", hang: CLOSING });

    expect(status).toBe(3);
    expect(interrupted).toMatchObject({ signal: "SIGINT", stage: "start" });
    expect(exitDelays.first).toBeLessThan(7_500);
    expect(callsAfter.some((call) => call.endsWith("kill candidate"))).toBe(true);
    expectBenchLockReleased();
  });

  // Le rangement qui échoue (le `docker compose rm` du candidat refusé) est dit, sans ôter le code 3 :
  // le code 1 est celui d'un plantage que le banc n'a pas su ranger.
  it("still exits with code 3, saying so, when the cleanup itself fails", async () => {
    const { status, stderr, interrupted } = await interruptedCalibration({ block: START, signal: "SIGINT", fail: "compose * rm --stop --force candidate" });

    expect(status).toBe(3);
    expect(stderr).toContain("Cleanup after the interruption failed");
    expect(stderr).toContain("interrupted: SIGINT during reading 1/1");
    expect(interrupted).toMatchObject({ signal: "SIGINT", stage: "start" });
    expectBenchLockReleased();
  });

  it("exits at once on a second signal", async () => {
    const { status, interrupted, exitDelays } = await interruptedCalibration({ block: START, signal: "SIGINT", hang: CLOSING, second: "SIGTERM" });

    expect(status).toBe(3);
    expect(interrupted).toMatchObject({ signal: "SIGINT", stage: "start" });
    expect(exitDelays.second).toBeLessThan(1_500);
    expectBenchLockReleased();
  });
});
