// `npm test` : lance `vitest run`, en tenant le verrou du banc (outil `test`)
// du début à la fin quand les fichiers lancés touchent la pile (#209), y
// compris sur échec et sur interruption (#94). Les tests
// du Seam A écrivent sur la pile, et l'un d'eux redémarre le legacy (#67) :
// aucun autre outil du banc ne doit la recréer ou la mesurer pendant ce temps.
//
// Avant Vitest, sous le verrou, quand la pile est nécessaire : la pile est commune à tous les
// worktrees, et reconstruite si ses images ne viennent pas de cette copie du
// dépôt (scripts/stack-sync.ts, #179).
//
// Seulement si les fichiers lancés touchent la pile (#209) : `vitest list` dit
// le projet de chaque fichier, et tout projet autre que `pure` (vitest.config.ts,
// tests/stack-scope.ts) en a besoin. Les autres tournent sans verrou du banc ni
// resynchronisation de la pile, et sans le PID de ce processus : leur garde
// (tests/pure-guard.setup.ts) échoue sur tout test qui toucherait la pile. Une
// liste qu'on ne sait pas lire compte comme « a besoin de la pile ».
//
// Les arguments sont passés à Vitest : `npm test -- <fichier>`.
//
// Limite : tué par SIGKILL, ce processus ne peut rien relayer. Vitest continue
// alors seul, et le verrou du banc, orphelin, sera repris par le prochain
// outil du banc.
//
// Sans dépendance hors de Node : le script est copié tel quel dans un dépôt
// temporaire par ses tests, à côté d'un faux scripts/stack-sync.ts.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { constants } from "node:os";
import { acquireBenchLockOrExit, NPM_TEST_PID } from "../shared/bench-lock.ts";

const VITEST = new URL("../node_modules/vitest/vitest.mjs", import.meta.url).pathname;
const STACK_SYNC = new URL("./stack-sync.ts", import.meta.url).pathname;

// Projet des fichiers que les arguments sélectionnent : `pure` seul, ou la pile.
function needsStack(args: string[]): boolean {
  // Les arguments d'abord : `--json` prend le mot suivant pour un nom de fichier.
  const listing = spawnSync(process.execPath, [VITEST, "list", ...args, "--filesOnly", "--json"], { encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
  if (listing.status !== 0) return true;
  try {
    const files: unknown = JSON.parse(listing.stdout);
    if (!Array.isArray(files)) return true;
    return files.some((file) => typeof file !== "object" || file === null || (file as { projectName?: unknown }).projectName !== "pure");
  } catch {
    return true;
  }
}

const stack = needsStack(process.argv.slice(2));
const lock = stack ? acquireBenchLockOrExit({ tool: "test" }) : undefined;

// Chaque enfant (la resynchronisation de la pile, puis Vitest) tourne dans son
// propre groupe de processus (`detached`) : Ctrl+C, envoyé par le terminal au
// groupe de premier plan, ne l'atteint que par le relais ci-dessous. Sinon il
// recevrait SIGINT deux fois, du terminal et du relais ; Vitest n'écoute le
// signal qu'une fois, et le second l'arrêterait au milieu de son nettoyage
// (#94). Ce processus ne peut pas savoir si un SIGINT visait son groupe ou lui
// seul : il relaie donc toujours, et l'enfant ne l'entend que de lui.
function launch(args: string[], env: NodeJS.ProcessEnv = process.env): ChildProcess {
  return spawn(process.execPath, args, { stdio: "inherit", detached: true, env });
}

// Interruption : la première est relayée à l'enfant en cours, une seule fois.
// npm relaie lui aussi SIGINT et SIGTERM à ce processus, qui les reçoit donc en
// double sous Ctrl+C. Le verrou du banc n'est libéré qu'à la fin de l'enfant,
// après son nettoyage. Pour l'arrêter sans attendre : SIGKILL sur son PID.
let child: ChildProcess | undefined;
let sync: ChildProcess | undefined;
let relayed = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (relayed) return;
    relayed = true;
    // La resynchronisation lance `docker compose` : le signal vise tout son
    // groupe, sinon la pile serait encore recréée verrou libéré.
    const syncGroup = child === undefined || child !== sync ? undefined : sync?.pid;
    if (syncGroup !== undefined) process.kill(-syncGroup, signal);
    else child?.kill(signal);
  });
}

function fail(message: string): never {
  lock?.release();
  console.error(message);
  process.exit(1);
}

function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  return code ?? 128 + (signal === null ? 0 : (constants.signals[signal] ?? 0));
}

// Vitest reçoit le PID de ce processus, détenteur du verrou du banc : son
// globalSetup refuse de démarrer sans lui (#163, tests/bench-lock-held.setup.ts).
function runVitest(): void {
  const env = stack ? { ...process.env, [NPM_TEST_PID]: String(process.pid) } : process.env;
  const vitest = launch([VITEST, "run", ...process.argv.slice(2)], env);
  child = vitest;
  vitest.once("error", (error) => fail(`Cannot launch Vitest: ${error.message}`));
  vitest.once("exit", (code, signal) => {
    lock?.release();
    process.exit(exitCodeOf(code, signal));
  });
}

// Pile resynchronisée sous le verrou, puis Vitest ; sans la pile, Vitest seul.
function syncThenRun(): void {
  const syncing = launch([STACK_SYNC]);
  sync = syncing;
  child = syncing;
  syncing.once("error", (error) => fail(`Cannot sync the stack: ${error.message}`));
  syncing.once("exit", (code, signal) => {
    // Interrompue, ou en échec : Vitest n'est pas lancé.
    if (relayed || code !== 0) {
      lock?.release();
      process.exit(code === 0 ? 128 + constants.signals.SIGINT : exitCodeOf(code, signal));
    }
    runVitest();
  });
}

if (stack) syncThenRun();
else runVitest();
