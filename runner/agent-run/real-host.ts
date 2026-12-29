// Hôte réel d'agent-run (runner/agent-run/host.ts) : Git et `gh` sur le dépôt,
// Docker par des commandes bornées (#118), la pile, le verrou du banc, et le
// Mac de Karim (caffeinate, pmset).
//
// Le conteneur de l'agent tourne dans son propre groupe de processus : un
// Ctrl+C du terminal atteint agent-run seul, qui supprime le conteneur
// lui-même. Le `docker run` de l'agent n'a pas d'autre délai que le plafond ;
// toute autre commande Docker est bornée, et son délai dépassé est une panne
// du banc (`docker-unresponsive`). Ce `docker run` est le seul appel à Docker
// hors de spawnCommand (tests/docker-timeout.test.ts) : son journal s'écrit au
// fil de l'eau dans un fichier, et son échéance est celle du plafond.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { freemem, homedir, hostname, loadavg, platform, totalmem, userInfo } from "node:os";
import { dirname, join, relative } from "node:path";
import { expurgate, readLegacyFiles, workDirRefusal } from "../../scripts/legacy-copy.ts";
import { buildStack } from "../../scripts/stack-build.ts";
import { benchContainers } from "../../scripts/trial-agent.ts";
import { acquireBenchLock, BENCH_STATE_DIR } from "../../shared/bench-lock.ts";
import { DOCKER_TIMEOUTS, DockerUnresponsive } from "../../shared/docker-timeouts.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { framingFiles } from "../../score/configuration-git.ts";
import { refusalHistory } from "./refusals.ts";
import type { AgentExit, Host, RunState, UsedRuns } from "./host.ts";
import { DOCKERFILE_LABEL } from "./plan.ts";
import { GATEWAY_HOST, GATEWAY_IMAGE, RULES_VARIABLE } from "../agents/gateway/gateway.ts";
import { readSessionFiles } from "./session-files.ts";
import type { ContainerState } from "../provided-stack/stack.ts";
import type { Material } from "./value-probe.ts";
import { availableMemoryOf, DEFAULT_OLLAMA_URL, OLLAMA_LOG_VARIABLE, OLLAMA_URL_VARIABLE } from "./model-server.ts";

// État d'un lancement en cours (D3), dans le dossier d'état du banc.
export const RUN_STATE_FILE = join(BENCH_STATE_DIR, "agent-run-state.json");
// Au plafond, SIGTERM puis SIGKILL après ce délai (spec, « Plafond
// atteint »). Objet modifiable : les tests le raccourcissent.
export const AGENT_STOP = { graceSeconds: 30 };

function run(command: string, args: readonly string[]): string {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status}): ${result.stderr.trim()}`);
  return result.stdout;
}

const git = (...args: string[]) => run("git", args).trim();

const refusals = refusalHistory(ROOT, join(BENCH_STATE_DIR, "refused-conditions"));

function usedRunNames(configuration: string): UsedRuns {
  const prefix = `agent-run/${configuration}/`;
  const branches = run("git", ["ls-remote", "--heads", "origin", `refs/heads/${prefix}*`])
    .split("\n")
    .flatMap((line) => {
      const ref = line.split("\t")[1];
      return ref === undefined ? [] : [ref.slice(`refs/heads/${prefix}`.length)];
    });
  const pulls = JSON.parse(run("gh", ["pr", "list", "--state", "all", "--limit", "5000", "--json", "headRefName,state"])) as { headRefName: string; state: string }[];
  const ours = pulls.filter(({ headRefName }) => headRefName.startsWith(prefix)).map(({ headRefName, state }) => ({ name: headRefName.slice(prefix.length), state }));
  return {
    names: [...new Set([...branches, ...ours.map(({ name }) => name)])],
    open: ours.filter(({ state }) => state === "OPEN").length,
    closedUnmerged: ours.filter(({ state }) => state === "CLOSED").map(({ name }) => name),
  };
}

// Commande Docker bornée ; un délai dépassé est rendu comme un message.
async function bounded(args: string[], timeoutMs = DOCKER_TIMEOUTS.command): Promise<{ code: number; stdout: string; stderr: string } | { unresponsive: string }> {
  try {
    return await spawnCommand("docker", args, { allowFailure: true, timeoutMs });
  } catch (error) {
    if (error instanceof DockerUnresponsive) return { unresponsive: error.message };
    throw error;
  }
}

async function docker(args: string[], timeoutMs?: number): Promise<{ code: number; stdout: string; stderr: string }> {
  const result = await bounded(args, timeoutMs);
  if ("unresponsive" in result) throw new Error(result.unresponsive);
  return result;
}

// Une image du banc, lue par son nom complet (#312). Quand le Resource Saver a
// arrêté la VM, le proxy de Docker Desktop répond lui-même 404 au nom court
// d'une image présente, sans réveiller la VM ; le nom complet atteint le démon
// (relevé le 29/12, Docker Desktop 4.55.0, même identifiant sous les deux
// noms). Les images du banc ont un nom court, sans registre ni étiquette.
const inspectImage = (name: string, format: string) => docker(["image", "inspect", `docker.io/library/${name}`, "--format", format]);

export async function runAgent({ args, container, journalPath, stderrPath, ceilingMs, abort }: Parameters<Host["docker"]["runAgent"]>[0]): Promise<AgentExit> {
  const journal = openSync(journalPath, "w");
  const stderr = openSync(stderrPath, "w");
  let child: ChildProcess;
  try {
    child = spawn("docker", args, { cwd: ROOT, stdio: ["ignore", journal, stderr], detached: true });
  } finally {
    closeSync(journal);
    closeSync(stderr);
  }
  let stoppedAtCeiling = false;
  let dockerFailure: string | undefined;
  const failed = (result: Awaited<ReturnType<typeof bounded>>) => {
    if ("unresponsive" in result) dockerFailure ??= result.unresponsive;
  };
  const ceiling = setTimeout(() => {
    stoppedAtCeiling = true;
    void bounded(["stop", "--time", String(AGENT_STOP.graceSeconds), container], DOCKER_TIMEOUTS.command + AGENT_STOP.graceSeconds * 1000).then(failed);
  }, ceilingMs);
  // Échéance propre du client : le plafond, le délai d'arrêt, puis celui
  // d'une commande. Au-delà, le démon n'a pas arrêté le conteneur : panne du
  // banc, comme toute commande Docker sans réponse (#118).
  const deadlineMs = ceilingMs + AGENT_STOP.graceSeconds * 1000 + DOCKER_TIMEOUTS.command;
  const deadline = setTimeout(() => {
    dockerFailure ??= `Docker did not stop the agent container within ${deadlineMs} ms, the bench killed its client: docker run ${container}`;
    child.kill("SIGKILL");
  }, deadlineMs);
  const removed = () => void bounded(["rm", "--force", container]).then(failed);
  // Un signal reçu avant que l'écoute ne soit posée n'est jamais perdu.
  if (abort.aborted) removed();
  else abort.addEventListener("abort", removed, { once: true });
  const clientCode = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  clearTimeout(ceiling);
  clearTimeout(deadline);
  abort.removeEventListener("abort", removed);
  if (abort.aborted) return { exitCode: clientCode, stoppedAtCeiling, oomKilled: false, ...(dockerFailure === undefined ? {} : { dockerFailure }) };
  const inspected = await bounded(["inspect", container, "--format", "{{.State.ExitCode}} {{.State.OOMKilled}}"]);
  if ("unresponsive" in inspected) return { exitCode: clientCode, stoppedAtCeiling, oomKilled: false, dockerFailure: inspected.unresponsive };
  if (inspected.code !== 0) {
    // Le conteneur n'existe pas : `docker run` n'a pas pu le créer. Le démon
    // est interrogé seul ; muet, c'est une panne du banc.
    const version = await bounded(["version", "--format", "{{.Server.Version}}"], DOCKER_TIMEOUTS.daemonCheck);
    const silent = "unresponsive" in version ? version.unresponsive : version.code !== 0 ? `docker version failed: ${version.stderr.trim()}` : undefined;
    return { exitCode: clientCode, stoppedAtCeiling, oomKilled: false, ...(silent === undefined ? {} : { dockerFailure: silent }) };
  }
  const [code, oom] = inspected.stdout.trim().split(" ");
  return { exitCode: Number(code), stoppedAtCeiling, oomKilled: oom === "true", ...(dockerFailure === undefined ? {} : { dockerFailure }) };
}

export async function startGateway(name: string, network: string, rules: Parameters<Host["docker"]["startGateway"]>[2]): Promise<void> {
  const checked = async (args: string[]) => {
    const result = await docker(args);
    if (result.code !== 0) throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${result.stderr.trim()}`);
    return result;
  };
  await checked(["network", "create", "--internal", network]);
  // Le secret d'un relais passe au conteneur de la passerelle par le seul nom
  // de sa variable (#256, A5).
  const secret = rules.relay === undefined ? [] : ["--env", rules.relay.credential.variable];
  await checked(["run", "--detach", "--name", name, "--cap-drop", "ALL", "--security-opt", "no-new-privileges", ...secret, "--env", `${RULES_VARIABLE}=${JSON.stringify(rules)}`, GATEWAY_IMAGE]);
  await checked(["network", "connect", "--alias", GATEWAY_HOST, network, name]);
  // La passerelle écoute dès sa première ligne.
  for (let attempt = 0; attempt < 50; attempt++) {
    if ((await checked(["logs", name])).stdout.includes('"kind":"started"')) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`The gateway ${name} does not listen`);
}

// Relecture Gemini de #330 : un réseau qui reste fait échouer le retrait,
// avec la réponse de Docker ; un réseau absent n'est pas un échec.
export async function removeNetwork(network: string): Promise<string | undefined> {
  const removed = await docker(["network", "rm", network]);
  if (removed.code === 0) return undefined;
  const still = await docker(["network", "inspect", network, "--format", "{{.Name}}"]);
  return still.code === 0 ? `docker network rm ${network} failed: ${removed.stderr.trim()}` : undefined;
}

// Les noms d'agent-run commencent par `agent-run-` (conteneur de l'agent,
// sondes, pile, passerelle, réseau). Le filtre de Docker est doublé d'un
// filtre exact sur le nom.
const LAUNCH_PREFIX = "agent-run-";
export async function launchContainers(): Promise<string[]> {
  const listed = await docker(["ps", "--all", "--filter", `name=${LAUNCH_PREFIX}`, "--format", "{{.Names}}"]);
  if (listed.code !== 0) throw new Error(`docker ps failed: ${listed.stderr.trim()}`);
  return listed.stdout.split("\n").filter((name) => name.startsWith(LAUNCH_PREFIX));
}
export async function launchNetworks(): Promise<string[]> {
  const listed = await docker(["network", "ls", "--filter", `name=${LAUNCH_PREFIX}`, "--format", "{{.Name}}"]);
  if (listed.code !== 0) throw new Error(`docker network ls failed: ${listed.stderr.trim()}`);
  return listed.stdout.split("\n").filter((name) => name.startsWith(LAUNCH_PREFIX) && name.endsWith("-net"));
}

export async function sessionFiles(container: string, directory: string): Promise<string | undefined> {
  const target = mkdtempSync(join("/tmp", "agent-run-session-"));
  try {
    const result = await docker(["cp", `${container}:${directory}/.`, target]);
    if (result.code !== 0) return undefined;
    return readSessionFiles(target);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
}

// Docker de la pile fournie (#311) : ses conteneurs, et ce que la sonde des
// valeurs rapatrie sur l'hôte. Commandes bornées comme toutes les autres.
// Sonde réseau et réponses HTTP jouées dans un conteneur de la pile : vingt
// contrôles, dont deux tunnels de 20 s au plus. Délai propre à la pile, hors
// de shared/docker-timeouts.ts, que surveille la liste blanche de #329.
const STACK_PROBE_MS = 5 * 60_000;
async function inspected(container: string): Promise<{ State: { Running: boolean; OOMKilled: boolean; FinishedAt: string }; Config: { Env: string[] | null }; NetworkSettings: { Networks: Record<string, unknown> | null } } | undefined> {
  const result = await docker(["inspect", container, "--format", "{{json .}}"]);
  return result.code === 0 ? JSON.parse(result.stdout) : undefined;
}

export const providedStackDocker: Host["providedStack"] = {
  imageId: async (name) => {
    const result = await inspectImage(name, "{{.Id}}");
    return result.code === 0 ? result.stdout.trim() : undefined;
  },
  run: async (args) => {
    const result = await docker(args);
    return { code: result.code, output: `${result.stdout}${result.stderr}` };
  },
  exec: async (container, command) => {
    const result = await docker(["exec", container, ...command], STACK_PROBE_MS);
    return { code: result.code, output: `${result.stdout}${result.stderr}` };
  },
  state: async (container): Promise<ContainerState | undefined> => {
    const found = await inspected(container);
    if (found === undefined) return undefined;
    return { running: found.State.Running, oomKilled: found.State.OOMKilled, ...(found.State.Running ? {} : { finishedAt: found.State.FinishedAt }), networks: Object.keys(found.NetworkSettings.Networks ?? {}) };
  },
  remove: async (container) => void (await docker(["rm", "--force", container])),
  labeled: async (label) => (await docker(["ps", "--all", "--filter", `label=${label}`, "--format", "{{.Names}}"])).stdout.split("\n").filter((name) => name !== ""),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  networks: async (container) => {
    const found = await inspected(container);
    return found === undefined ? undefined : Object.keys(found.NetworkSettings.Networks ?? {});
  },
  env: async (container) => (await inspected(container))?.Config.Env ?? undefined,
  networkInternal: async (network) => {
    const result = await docker(["network", "inspect", network, "--format", "{{.Internal}}"]);
    const flag = result.stdout.trim();
    return result.code !== 0 || (flag !== "true" && flag !== "false") ? undefined : flag === "true";
  },
  diff: async (container) => {
    const result = await docker(["diff", container]);
    return result.code === 0 ? result.stdout : undefined;
  },
  copyOut: async (container, path) => {
    const target = mkdtempSync(join("/tmp", "agent-run-stack-copy-"));
    try {
      const copied = join(target, "copied");
      const result = await docker(["cp", `${container}:${path}`, copied]);
      // Rien de lu n'est jamais « rien trouvé » (relecture Gemini de #330).
      if (result.code !== 0 || !existsSync(copied)) return undefined;
      const kind = lstatSync(copied);
      if (kind.isSymbolicLink()) return [];
      if (!kind.isDirectory()) return [{ source: `${container}:${path}`, content: readFileSync(copied) }];
      return readdirSync(copied, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry): Material => {
          const file = join(entry.parentPath, entry.name);
          return { source: `${container}:${path}/${relative(copied, file)}`, content: readFileSync(file) };
        });
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  },
};

// Fin du journal du serveur de modèle que garde le diagnostic.
const SERVER_LOG_TAIL = 200_000;
// Charger un modèle de 14 Go prend des minutes.
const MODEL_LOAD_MS = 10 * 60_000;

export function ollama(env: NodeJS.ProcessEnv): Host["modelServer"] {
  const url = env[OLLAMA_URL_VARIABLE] || DEFAULT_OLLAMA_URL;
  const port = () => new URL(url).port || "11434";
  const get = async (path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<any> => {
    const response = await fetch(new URL(path, url), { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`${path} answers ${response.status}: ${(await response.text()).slice(0, 500)}`);
    return response.json();
  };
  const log = () => {
    const path = env[OLLAMA_LOG_VARIABLE];
    if (path === undefined || path === "" || !existsSync(path)) return undefined;
    return readFileSync(path, "utf8");
  };
  const availableMemory = () => (platform() === "darwin" ? availableMemoryOf(run("vm_stat", [])) : Number(/^MemAvailable:\s+(\d+) kB/m.exec(readFileSync("/proc/meminfo", "utf8"))?.[1]) * 1024);
  return {
    upstream: () => `http://host.docker.internal:${port()}`,
    port,
    // `keep_alive: 0` décharge le modèle (FAQ d'Ollama).
    unload: async (model) => void (await get("/api/generate", { method: "POST", body: JSON.stringify({ model, keep_alive: 0, stream: false }) }, 60_000)),
    // Chargé sans prompt, et gardé le temps d'un run.
    load: async (model) => void (await get("/api/generate", { method: "POST", body: JSON.stringify({ model, keep_alive: "24h", stream: false }) }, MODEL_LOAD_MS)),
    facts: async () => {
      const text = log();
      return {
        version: (await get("/api/version")).version,
        models: (await get("/api/tags")).models,
        loaded: (await get("/api/ps")).models,
        // La ligne de configuration du cloud est écrite au démarrage.
        log: text,
        availableMemoryBytes: availableMemory(),
      };
    },
    alive: async () => get("/api/version").then(() => true, () => false),
    // Une réponse d'un jeton, après l'agent : le serveur génère-t-il encore ?
    generates: async (model) => get("/api/generate", { method: "POST", body: JSON.stringify({ model, prompt: "ok", stream: false, options: { num_predict: 1 } }) }, MODEL_LOAD_MS).then(() => true, () => false),
    log: () => log()?.slice(-SERVER_LOG_TAIL),
    availableMemory,
  };
}

export function realHost(): Host {
  // Après la fermeture du terminal, écrire sur la sortie échoue : jamais fatal.
  process.stdout.on("error", () => undefined);
  return {
    root: ROOT,
    env: process.env,
    now: () => new Date(),
    print: (line) => {
      try {
        process.stdout.write(`${line}\n`);
      } catch {
        // Terminal fermé (D1).
      }
    },
    legacyCopy: () => expurgate(readLegacyFiles(ROOT)),
    repo: {
      dirty: () => run("git", ["status", "--porcelain"]).split("\n").filter((line) => line !== ""),
      head: () => git("rev-parse", "HEAD"),
      originMain: () => {
        git("fetch", "--quiet", "origin", "main");
        return git("rev-parse", "origin/main");
      },
      usedRunNames,
      startBranch: (branch, title) => {
        git("switch", "--create", branch);
        git("commit", "--allow-empty", "--message", `chore(agent-run): start ${title.toLowerCase()}`);
        git("push", "--set-upstream", "origin", branch);
        run("gh", ["pr", "create", "--draft", "--base", "main", "--head", branch, "--title", title, "--body", "Run launched by `migrabench agent-run`. Its outcome is committed on this branch when the agent ends (spec of step 6, ADR 0010)."]);
      },
      commit: (paths, message) => {
        git("add", "--force", "--", ...paths);
        git("commit", "--message", message);
        return git("rev-parse", "HEAD");
      },
      push: () => void git("push"),
      framingFiles: () => framingFiles(ROOT),
      refusedReadings: () => refusals.readings(),
      pendingRefusals: () => refusals.pending(),
      framedDeviations: () => refusals.deviations(),
      publishRefusal: (refusal) => refusals.publish(refusal),
    },
    docker: {
      image: async (name) => {
        const result = await inspectImage(name, "{{.Id}} {{json .Config.Labels}}");
        if (result.code !== 0) return { present: false };
        const [id = "", ...json] = result.stdout.trim().split(" ");
        const labels = JSON.parse(json.join(" ") || "null") as Record<string, string> | null;
        const digest = labels?.[DOCKERFILE_LABEL];
        return { present: true, id, ...(digest === undefined ? {} : { dockerfileDigest: digest }) };
      },
      build: async (image, dockerfileDir, labels) => {
        const result = await spawnCommand("docker", ["build", "--tag", image, ...Object.entries(labels).flatMap(([key, value]) => ["--label", `${key}=${value}`]), join(ROOT, dockerfileDir)], { inherit: true, allowFailure: true, timeoutMs: DOCKER_TIMEOUTS.imageBuild });
        if (result.code !== 0) throw new Error(`docker build of ${image} failed (${result.code})`);
      },
      buildContext: async (image, contextDir, dockerfile) => {
        const result = await spawnCommand("docker", ["build", "--tag", image, "--file", join(contextDir, dockerfile), contextDir], { inherit: true, allowFailure: true, timeoutMs: DOCKER_TIMEOUTS.imageBuild });
        if (result.code !== 0) throw new Error(`docker build of ${image} failed (${result.code})`);
      },
      removeImage: async (image) => void (await docker(["image", "rm", "--force", image])),
      version: async (image, command) => {
        const result = await docker(["run", "--rm", image, ...command]);
        if (result.code !== 0) throw new Error(`No version of the tool in ${image}: ${result.stderr.trim()}`);
        return result.stdout.trim();
      },
      // Relevé le 04/12 : MemTotal 8216887296, plateforme « Docker Desktop
      // 4.55.0 (213807) » (#250).
      vm: async () => {
        const [memory, processors] = (await docker(["info", "--format", "{{.MemTotal}} {{.NCPU}}"])).stdout.trim().split(" ").map(Number);
        const memoryBytes = memory ?? Number.NaN;
        const ncpu = processors !== undefined && Number.isInteger(processors) && processors > 0 ? processors : undefined;
        const desktop = (await docker(["version", "--format", "{{.Server.Platform.Name}}"])).stdout.trim();
        if (!Number.isInteger(memoryBytes) || memoryBytes <= 0 || desktop === "") throw new Error(`Docker gives no memory or no platform for its VM: ${memoryBytes}, ${desktop}`);
        return { memoryBytes, desktop, ...(ncpu === undefined ? {} : { ncpu }) };
      },
      // L'image de la passerelle, déjà vérifiée : un conteneur sans réseau qui
      // ne fait rien (Resource Saver de Docker Desktop).
      wake: async () => {
        const result = await docker(["run", "--rm", "--network", "none", "--entrypoint", "true", GATEWAY_IMAGE]);
        if (result.code !== 0) throw new Error(`docker run of ${GATEWAY_IMAGE} failed: ${result.stderr.trim()}`);
      },
      probe: async (args) => {
        const result = await docker(args);
        return { code: result.code, output: `${result.stdout}${result.stderr}` };
      },
      benchContainers: async () => benchContainers((await docker(["ps", "--format", "{{.Names}}"])).stdout),
      runAgent,
      remove: async (name) => void (await docker(["rm", "--force", name])),
      startGateway,
      gatewayRunning: async (name) => (await docker(["inspect", name, "--format", "{{.State.Running}}"])).stdout.trim() === "true",
      gatewayLog: async (name) => {
        const result = await docker(["logs", name]);
        return result.code === 0 ? result.stdout : undefined;
      },
      // Le conteneur ou le réseau peuvent n'avoir jamais existé : seul un
      // réseau qui reste après son retrait est un échec.
      removeGateway: async (name, network) => {
        await docker(["rm", "--force", name]);
        return removeNetwork(network);
      },
      removeNetwork,
      launchContainers,
      launchNetworks,
      sessionFiles,
    },
    modelServer: ollama(process.env),
    providedStack: providedStackDocker,
    stack: {
      stop: async () => {
        const result = await docker(["compose", "stop"]);
        if (result.code !== 0) throw new Error(`docker compose stop failed: ${result.stderr.trim()}`);
      },
      up: async () => {
        const status = await buildStack();
        if (status !== 0) console.error("docker compose up failed: run npm run stack:up");
      },
    },
    lock: {
      acquire: () => {
        const lock = acquireBenchLock({ tool: "agent-run" });
        return lock.ok ? { ok: true, held: lock.held, release: lock.release } : { ok: false, message: lock.message };
      },
    },
    machine: {
      load: () => ({ loadAverage: loadavg(), freeMemoryBytes: freemem(), totalMemoryBytes: totalmem() }),
      pmsetLog: () => (platform() === "darwin" ? run("pmset", ["-g", "log"]) : ""),
      keepAwake: () => {
        if (platform() !== "darwin") return () => undefined;
        // -i : pas de veille d'inactivité ; -s : pas de veille sur secteur
        // (page de manuel de caffeinate). La veille au capot fermé reste
        // possible : elle est relevée dans pmset (D4).
        const child = spawn("caffeinate", ["-i", "-s", "-w", String(process.pid)], { stdio: "ignore" });
        return () => void child.kill();
      },
      home: homedir(),
      user: userInfo().username,
      host: hostname(),
    },
    signals: {
      listen: (handler) => {
        const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
        for (const signal of signals) process.on(signal, handler);
        return () => {
          for (const signal of signals) process.off(signal, handler);
        };
      },
    },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    temp: (prefix) => {
      const dir = realpathSync(mkdtempSync(join("/tmp", prefix)));
      const refusal = workDirRefusal(dir, { root: realpathSync(ROOT), home: realpathSync(homedir()) });
      if (refusal !== undefined) {
        rmSync(dir, { recursive: true, force: true });
        throw new Error(refusal);
      }
      return dir;
    },
    state: {
      read: () => (existsSync(RUN_STATE_FILE) ? (JSON.parse(readFileSync(RUN_STATE_FILE, "utf8")) as RunState) : undefined),
      write: (state) => {
        mkdirSync(dirname(RUN_STATE_FILE), { recursive: true });
        writeFileSync(RUN_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
      },
      clear: () => rmSync(RUN_STATE_FILE, { force: true }),
    },
  };
}
