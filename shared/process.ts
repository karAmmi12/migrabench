// Lancement des commandes du banc depuis la racine du dépôt (Git, Docker,
// Playwright), partagé par l'oracle et le runner.
import { AsyncLocalStorage } from "node:async_hooks";
import { type ChildProcess, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { citedCommand, DOCKER_TIMEOUTS, DockerUnresponsive } from "./docker-timeouts.ts";
import { ROOT } from "./root.ts";

export interface SpawnOptions {
  // Variables ajoutées à l'environnement du processus courant.
  env?: Record<string, string>;
  // Sorties affichées dans le terminal au lieu d'être capturées ; avec
  // `logFile`, affichées et ajoutées au fichier.
  inherit?: boolean;
  // Fichier où ajouter la sortie standard et la sortie d'erreur mêlées (brut d'une phase).
  logFile?: string;
  // Rendre le code au lieu de rejeter quand la commande échoue.
  allowFailure?: boolean;
  // Lancée par une tâche interruptible (#71) : la commande tourne dans son
  // propre groupe de processus, que l'interruption arrête en entier. Hors
  // d'une tâche interruptible, l'option est sans effet : Ctrl+C doit atteindre
  // la commande par le groupe de premier plan, faute de relais.
  processGroup?: boolean;
  // Signal d'abandon : la commande est alors arrêtée par SIGKILL, et son
  // code rendu comme celui d'une commande en échec.
  abort?: AbortSignal;
  // Délai d'une commande `docker` (#118), DOCKER_TIMEOUTS.command à défaut :
  // au-delà, elle est tuée et rejette avec DockerUnresponsive, même avec
  // `allowFailure`. Sans effet sur les autres commandes, sans délai.
  timeoutMs?: number;
  // La durée de la commande dépend d'un autre que le démon (shared/docker-
  // timeouts.ts) : au délai, le démon est d'abord interrogé seul. S'il répond,
  // la commande échoue comme une commande ordinaire.
  daemonCheck?: boolean;
  // L'interrogation elle-même : son délai dépassé n'est signalé que par la
  // commande qu'elle vérifie, qui est la preuve.
  daemonProbe?: boolean;
}

export interface SpawnResult {
  code: number;
  // Sortie standard capturée, vide avec `inherit` seul.
  stdout: string;
  // Sortie d'erreur capturée, vide avec `inherit` seul.
  stderr: string;
}

export function spawnCommand(command: string, args: readonly string[], options: SpawnOptions = {}): Promise<SpawnResult> {
  const { env = {}, inherit = false, logFile, allowFailure = false, processGroup = false, abort, timeoutMs, daemonCheck = false, daemonProbe = false } = options;
  return new Promise((resolve, reject) => {
    const scope = interruptible.getStore();
    if (scope?.interruptedBy !== undefined) return reject(new CommandsInterrupted(scope.interruptedBy));
    const tee = inherit && logFile !== undefined;
    const output = inherit && !tee ? "inherit" : "pipe";
    const detached = processGroup && scope !== undefined;
    const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", output, output], detached });
    const log = logFile === undefined ? undefined : createWriteStream(logFile, { flags: "a" });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      log?.write(chunk);
      if (tee) process.stdout.write(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      log?.write(chunk);
      if (tee) process.stderr.write(chunk);
    });
    scope?.children.add(child);
    if (detached && child.pid !== undefined) scope?.groups.add(child.pid);
    const stop = () => child.kill("SIGKILL");
    if (abort?.aborted) stop();
    else abort?.addEventListener("abort", stop, { once: true });
    const bound = command === "docker" ? (timeoutMs ?? DOCKER_TIMEOUTS.command) : undefined;
    let timedOut = false;
    let settled = false;
    let forceKill: NodeJS.Timeout | undefined;
    const kill = (signal: NodeJS.Signals) => {
      if (detached && child.pid !== undefined) signalGroup(child.pid, signal);
      else child.kill(signal);
    };
    const timer =
      bound === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            kill("SIGTERM");
            forceKill = setTimeout(() => {
              kill("SIGKILL");
              // Un fils de la commande (extension de `docker`) peut garder ses
              // sorties ouvertes : elles sont abandonnées.
              child.stdout?.destroy();
              child.stderr?.destroy();
              finish(null);
            }, DOCKER_TIMEOUTS.killGrace);
          }, bound);
    const settle = (code: number | null) => {
      if (code === 0 || allowFailure) resolve({ code: code ?? 1, stdout, stderr });
      else reject(new Error(`${command} ${args.join(" ")} exited with code ${code}${stderr === "" ? "" : `: ${stderr.trim()}`}`));
    };
    // Commande au-delà de son délai : démon muet, ou, avec `daemonCheck` et un
    // démon qui répond, échec ordinaire, écrit aussi dans le brut.
    const expire = async (limit: number) => {
      if (daemonCheck && (await daemonAnswers())) {
        const message = `Docker command still running after ${limit} ms, killed by the bench; the daemon answers: ${citedCommand(args)}`;
        stderr += `${message}\n`;
        const failed = () => (allowFailure ? resolve({ code: 1, stdout, stderr }) : reject(new Error(message)));
        if (log === undefined) failed();
        else log.end(`${message}\n`, failed);
        return;
      }
      const error = new DockerUnresponsive(args, limit);
      // Avant le rejet : l'appelant peut avaler l'erreur.
      if (!daemonProbe) for (const watcher of dockerWatchers) watcher(error);
      if (log === undefined) reject(error);
      else log.end(() => reject(error));
    };
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(forceKill);
      scope?.children.delete(child);
      abort?.removeEventListener("abort", stop);
      if (timedOut) void expire(bound!).catch(reject);
      else if (log === undefined) settle(code);
      else log.end(() => settle(code));
    };
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", finish);
  });
}

// Appelés dès qu'une commande docker dépasse son délai (#118), quel que soit
// son appelant : la mesure s'arrête même si l'erreur est avalée.
const dockerWatchers = new Set<(error: DockerUnresponsive) => void>();

export function watchDockerTimeouts(watcher: (error: DockerUnresponsive) => void): () => void {
  dockerWatchers.add(watcher);
  return () => dockerWatchers.delete(watcher);
}

// Le démon répond-il ? `docker version` n'interroge que lui. Une commande
// refusée par une interruption ne dit rien de lui : il n'est pas déclaré muet.
async function daemonAnswers(): Promise<boolean> {
  try {
    const { code } = await spawnCommand("docker", ["version", "--format", "{{.Server.Version}}"], { allowFailure: true, timeoutMs: DOCKER_TIMEOUTS.daemonCheck, daemonProbe: true });
    return code === 0;
  } catch (error) {
    return error instanceof CommandsInterrupted;
  }
}

// Sortie standard d'une commande qui doit réussir, sans les blancs des bords.
export async function stdoutOf(command: string, args: readonly string[], options: Pick<SpawnOptions, "daemonCheck"> = {}): Promise<string> {
  return (await spawnCommand(command, args, options)).stdout.trim();
}

// Commandes interruptibles (#71) : celles qu'une tâche lance, directement ou
// par ses rappels et ses minuteries, depuis `run`. `interrupt` relaie le
// signal reçu à celles qui tournent (à tout leur groupe pour celles lancées
// avec `processGroup`), et toute commande lancée ensuite par la tâche est
// refusée : la tâche ne peut plus rien démarrer. `kill` arrête par SIGKILL ce
// qui reste, groupes compris, même ce qui a survécu au chef de son groupe.
// Les commandes lancées hors de la tâche restent permises.
interface InterruptibleScope {
  children: Set<ChildProcess>;
  // Groupes de processus créés par la tâche, gardés après la fin de leur chef.
  groups: Set<number>;
  interruptedBy?: NodeJS.Signals;
}

const interruptible = new AsyncLocalStorage<InterruptibleScope>();

interface InterruptibleCommands<T> {
  result: Promise<T>;
  interrupt: (signal: NodeJS.Signals) => void;
  kill: () => void;
}

export function interruptibleCommands<T>(run: () => Promise<T>): InterruptibleCommands<T> {
  const scope: InterruptibleScope = { children: new Set(), groups: new Set() };
  const send = (signal: NodeJS.Signals) => {
    for (const group of scope.groups) signalGroup(group, signal);
    for (const child of scope.children) if (child.pid === undefined || !scope.groups.has(child.pid)) child.kill(signal);
  };
  return {
    result: interruptible.run(scope, run),
    interrupt: (signal) => {
      scope.interruptedBy ??= signal;
      send(signal);
    },
    kill: () => {
      scope.interruptedBy ??= "SIGKILL";
      send("SIGKILL");
    },
  };
}

// Un groupe déjà vide n'est pas une erreur.
function signalGroup(group: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-group, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

class CommandsInterrupted extends Error {
  constructor(signal: NodeJS.Signals) {
    super(`Command refused: interrupted by ${signal}`);
    this.name = "CommandsInterrupted";
  }
}
