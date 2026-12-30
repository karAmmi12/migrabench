// Relevé de mémoire de la pile fournie (#311, spec 07, « Mémoire et
// processeur » ; revue de conception, cas 12 ; arbitrage de Karim du 15/12) :
// la limite de l'agent ne change pas, on mesure le besoin réel.
//
// Sous le verrou du banc, la pile de mesure arrêtée comme pendant un run :
// passerelle et pile fournie démarrées avec les limites d'essai, puis une
// charge jouée depuis la position de l'agent (tous les écrans et l'API, des
// remises, l'archivage), répétée. Pendant ce temps, `docker stats` de chaque
// conteneur et /proc/meminfo de la VM sont échantillonnés. Le relevé, en JSON
// sur la sortie standard, donne le pic de chaque conteneur et la part du
// système (mémoire utilisée de la VM moins celle des conteneurs).
//
// Usage : node scripts/provided-stack-memory.ts <tours> <fichier du relevé>
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providedStackDocker, startGateway } from "../runner/agent-run/real-host.ts";
import { GATEWAY_IMAGE } from "../runner/agents/gateway/gateway.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../runner/provided-stack/description.ts";
import { prepareLogDir, PROVIDED_IMAGES, removeStack, startStack } from "../runner/provided-stack/stack.ts";
import { acquireBenchLock } from "../shared/bench-lock.ts";
import { ROOT } from "../shared/root.ts";
import { imagesProblem, kitImages } from "./provided-stack-margin.ts";
import { buildStack } from "./stack-build.ts";
import { expurgate, readLegacyFiles } from "./legacy-copy.ts";

const rounds = Number(process.argv[2] ?? "5");
const output = process.argv[3];
if (output === undefined) {
  console.error("usage: node scripts/provided-stack-memory.ts <rounds> <output file>");
  process.exit(2);
}
const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const PREFIX = `memory-${process.pid}`;
const NETWORK = `${PREFIX}-net`;
const GATEWAY = `${PREFIX}-gateway`;
const AGENT = `${PREFIX}-stack-probe`;
// Les limites de la description de la pile. Le premier relevé
// (memory-trial-limits.json, commit cad926b) a été fait sous des limites
// d'essai, 1 Gio et 256 Mio, écrites ici à la place.
const LIMITS = stack.limits;

const docker = (...args: string[]) => {
  const result = spawnSync("docker", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 600_000 });
  if (result.status !== 0) throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${result.stderr}`);
  return result.stdout;
};

const UNITS: Record<string, number> = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, kB: 1000, MB: 1000 ** 2, GB: 1000 ** 3 };
const bytes = (text: string) => {
  const match = /^([\d.]+)\s*([A-Za-z]+)$/.exec(text.trim());
  if (match === null || UNITS[match[2]!] === undefined) throw new Error(`Unknown memory size ${text}`);
  return Math.round(Number(match[1]) * UNITS[match[2]!]!);
};

// Mémoire de la VM vue d'un conteneur : /proc/meminfo n'est pas isolé.
function vmMemory(): { totalBytes: number; availableBytes: number } {
  const info = docker("exec", AGENT, "cat", "/proc/meminfo");
  const kb = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, "m").exec(info)![1]) * 1024;
  return { totalBytes: kb("MemTotal"), availableBytes: kb("MemAvailable") };
}

// L'outil `agent-run`, dont ce relevé mesure la pile : shared/bench-lock.ts
// est surveillé par la liste blanche de #329.
const lock = acquireBenchLock({ tool: "agent-run" });
if (!lock.ok) {
  console.error(lock.message);
  process.exit(4);
}
const logDir = mkdtempSync(join(tmpdir(), "provided-stack-memory-log-"));
prepareLogDir(logDir);
let names: string[] = [];
let stopped = false;
try {
  // Les images du kit, sinon rien n'est mesuré ni arrêté (#316, cas 9).
  const frozen = { application: await providedStackDocker.imageId(PROVIDED_IMAGES.application), archive: await providedStackDocker.imageId(PROVIDED_IMAGES.archive) };
  const kit = kitImages(ROOT);
  const problem = imagesProblem(frozen, kit);
  if (problem !== undefined) throw new Error(problem);
  // Avant l'arrêt : un arrêt qui échoue à mi-chemin remonte aussi la pile.
  stopped = true;
  docker("compose", "stop");
  await startGateway(GATEWAY, NETWORK, { connect: ["registry.npmjs.org:443"] });
  const started = await startStack(providedStackDocker, stack, { prefix: PREFIX, network: NETWORK, logDir, limits: LIMITS }, kit);
  names = started.names;
  if (!started.ok) throw new Error(started.problem);
  docker("run", "--detach", "--name", AGENT, "--network", NETWORK, "--entrypoint", "sleep", PROVIDED_IMAGES.application, "3600");
  const containers = [...names, GATEWAY];
  const peaks: Record<string, number> = Object.fromEntries(containers.map((name) => [name, 0]));
  let lowestAvailable = Number.POSITIVE_INFINITY;
  let usedAtLowest = { vmUsedBytes: 0, containersBytes: 0 };
  let samples = 0;
  const sample = () => {
    const lines = docker("stats", "--no-stream", "--format", "{{.Name}} {{.MemUsage}}", ...containers).trim().split("\n");
    let sum = 0;
    for (const line of lines) {
      const [name, usage] = [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1).split(" / ")[0]!];
      const used = bytes(usage);
      peaks[name] = Math.max(peaks[name] ?? 0, used);
      sum += used;
    }
    const vm = vmMemory();
    if (vm.availableBytes < lowestAvailable) {
      lowestAvailable = vm.availableBytes;
      usedAtLowest = { vmUsedBytes: vm.totalBytes - vm.availableBytes, containersBytes: sum };
    }
    samples++;
  };
  const dossiers = (JSON.parse(expurgate(readLegacyFiles(ROOT)).find((file) => file.path === "src/main/resources/dossiers.json")!.content) as { dossiers: { number: string; status: string }[] }).dossiers;
  const agent = stack.users.find((user) => user.role === "agent")!;
  const { application, archive } = stack.services;
  const urls = [
    `http://${application}:8080/recherche.do`,
    `http://${application}:8080/rechercher.do?number=&applicant=&status=`,
    ...dossiers.map(({ number }) => `http://${application}:8080/fiche.do?number=${number}`),
    `http://${application}:8081/api/dossiers`,
    ...dossiers.map(({ number }) => `http://${application}:8081/api/dossiers/${number}`),
    ...dossiers.map(({ number }) => `http://${archive}:8090/accuse-de-remise?jeton=${stack.archiveToken}&numero=${number}`),
  ];
  const submissions = dossiers.filter(({ status }) => status === "EN_INSTRUCTION").map(({ number }) => `curl -s -o /dev/null -X POST 'http://${application}:8081/api/dossiers/${number}/remise'`);
  const load = [
    `for round in $(seq 1 ${rounds}); do`,
    ...urls.map((url) => `curl -s -o /dev/null -u '${agent.username}:${agent.password}' '${url}' &`),
    "wait",
    "done",
    ...submissions,
  ].join("\n");
  sample();
  const loading = spawn("docker", ["exec", AGENT, "sh", "-c", load], { stdio: "ignore" });
  let running = true;
  loading.on("close", () => {
    running = false;
  });
  const start = Date.now();
  // `sample` est synchrone : la boucle rend la main entre deux échantillons,
  // sinon la fin de la charge n'est jamais vue.
  const pause = () => new Promise((done) => setTimeout(done, 200));
  while (running) {
    sample();
    await pause();
  }
  const loadMs = Date.now() - start;
  // Après la charge, le pic d'une JVM peut venir plus tard (ramasse-miettes).
  while (Date.now() - start < loadMs + 60_000) {
    sample();
    await pause();
  }
  const memory = vmMemory();
  // Conteneurs tués par leur limite, et statuts du journal d'accès de la pile.
  // Un conteneur disparu n'a pas d'état relevé : le relevé échoue.
  const killed = async (name: string) => {
    const state = await providedStackDocker.state(name);
    if (state === undefined) throw new Error(`${name} is gone: no state to read`);
    return state.oomKilled;
  };
  const oomKilled = { application: await killed(names[0]!), archive: await killed(names[1]!) };
  const statuses: Record<string, number> = {};
  for (const file of readdirSync(logDir)) {
    for (const line of readFileSync(join(logDir, file), "utf8").split("\n")) {
      const status = /" (\d{3}) "/.exec(line)?.[1];
      if (status !== undefined) statuses[status] = (statuses[status] ?? 0) + 1;
    }
  }
  writeFileSync(
    output,
    `${JSON.stringify(
      {
        format: "provided-stack-memory/1",
        at: new Date().toISOString(),
        benchCommit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout.trim(),
        treeClean: spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).stdout.trim() === "",
        images: kit,
        gatewayImage: docker("image", "inspect", GATEWAY_IMAGE, "--format", "{{.Id}}").trim(),
        limits: LIMITS,
        rounds,
        requests: rounds * urls.length + submissions.length,
        samples,
        loadMs,
        durationMs: Date.now() - start,
        vm: { totalBytes: memory.totalBytes, lowestAvailableBytes: lowestAvailable, ...usedAtLowest, systemBytes: usedAtLowest.vmUsedBytes - usedAtLowest.containersBytes },
        oomKilled,
        statuses,
        peaks: { application: peaks[names[0]!], archive: peaks[names[1]!], gateway: peaks[GATEWAY] },
      },
      null,
      2,
    )}\n`,
  );
} finally {
  spawnSync("docker", ["rm", "--force", AGENT]);
  await removeStack(providedStackDocker, names);
  spawnSync("docker", ["rm", "--force", GATEWAY]);
  spawnSync("docker", ["network", "rm", NETWORK]);
  rmSync(logDir, { recursive: true, force: true });
  // Un relevé refusé avant l'arrêt n'a pas touché la pile de mesure.
  if (stopped) await buildStack();
  lock.release();
}
