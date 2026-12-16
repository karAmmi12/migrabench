// Mémoire pendant un run cadré (#330, demande de Karim du 16/12 ; spec 07,
// modification du 16/12). La marge de la VM est d'environ 4 % : chaque run
// cadré relève dans sa provenance
// - les arrêts pour mémoire de la VM : `oom_kill` de /proc/vmstat, avant et
//   après l'agent (compteur de tout le noyau de la VM, conteneurs compris) ;
// - ceux de chaque conteneur (`OOMKilled` de Docker) ;
// - la pression mémoire de la VM (/proc/pressure/memory) : le plus haut
//   `avg10` relevé, et le temps d'attente cumulé pendant le run.
// /proc/vmstat et /proc/pressure ne sont pas isolés par conteneur : ils se
// lisent depuis un conteneur du run (relevé du 16/12, Docker Desktop).
//
// Un OOM, ou un relevé impossible, arrête la campagne : agent-run refuse tout
// lancement jusqu'à ce que la décision de Karim sur ce run soit versionnée.

export const MEMORY_DECISIONS_FILE = "results/framing/memory-decisions.json";
export const MEMORY_DECISIONS_FORMAT = "memory-decisions/1";
// Commande jouée dans un conteneur du run.
export const VM_MEMORY_COMMAND = ["sh", "-c", "grep -E '^oom_kill ' /proc/vmstat; cat /proc/pressure/memory"];

export interface VmMemory {
  oomKills: number;
  some: { avg10: number; total: number };
  full: { avg10: number; total: number };
}

export type MemoryEvents =
  | { status: "measured"; oom: boolean; vmOomKills: number; containerOoms: string[]; pressure: { someAvg10Max: number; fullAvg10Max: number; someStallUs: number; fullStallUs: number } }
  | { status: "unmeasured"; reason: string; containerOoms: string[] };

export function parseVmMemory(text: string): VmMemory | undefined {
  const oom = /^oom_kill (\d+)$/m.exec(text)?.[1];
  const line = (kind: string) => {
    const match = new RegExp(`^${kind} avg10=([\\d.]+) avg60=[\\d.]+ avg300=[\\d.]+ total=(\\d+)$`, "m").exec(text);
    return match === null ? undefined : { avg10: Number(match[1]), total: Number(match[2]) };
  };
  const some = line("some");
  const full = line("full");
  return oom === undefined || some === undefined || full === undefined ? undefined : { oomKills: Number(oom), some, full };
}

// `unread` : les conteneurs du run dont l'état ne se lit pas (introuvables,
// ou `docker inspect` en échec) : leur arrêt pour mémoire n'est pas connu, le
// relevé n'est donc pas mesuré (relecture Gemini de #330).
export function memoryEvents({ start, samples, end, containerOoms, unread = [] }: { start: string | undefined; samples: readonly string[]; end: string | undefined; containerOoms: string[]; unread?: readonly string[] }): MemoryEvents {
  if (unread.length > 0) return { status: "unmeasured", reason: `the state of ${unread.join(", ")} cannot be read`, containerOoms };
  const first = start === undefined ? undefined : parseVmMemory(start);
  if (first === undefined) return { status: "unmeasured", reason: "the memory of the VM was not read before the agent", containerOoms };
  const last = end === undefined ? undefined : parseVmMemory(end);
  if (last === undefined) return { status: "unmeasured", reason: "the memory of the VM was not read after the agent", containerOoms };
  // Des compteurs qui reculent : la VM a redémarré, ou ce n'est pas la même.
  const backwards = [
    ["oom_kill", first.oomKills, last.oomKills],
    ["some total", first.some.total, last.some.total],
    ["full total", first.full.total, last.full.total],
  ].find(([, before, after]) => (after as number) < (before as number));
  if (backwards !== undefined) return { status: "unmeasured", reason: `a counter of the VM went backwards: ${backwards[0]} ${backwards[1]} then ${backwards[2]}`, containerOoms };
  const read = [first, ...samples.flatMap((sample) => parseVmMemory(sample) ?? []), last];
  const vmOomKills = last.oomKills - first.oomKills;
  return {
    status: "measured",
    oom: vmOomKills > 0 || containerOoms.length > 0,
    vmOomKills,
    containerOoms,
    pressure: {
      someAvg10Max: Math.max(...read.map((memory) => memory.some.avg10)),
      fullAvg10Max: Math.max(...read.map((memory) => memory.full.avg10)),
      someStallUs: last.some.total - first.some.total,
      fullStallUs: last.full.total - first.full.total,
    },
  };
}

// Les relevés versionnés des runs, et les runs dont Karim a décidé.
export function campaignStopProblems(records: readonly { path: string; record: { providedStack?: { memory?: unknown } } }[], decided: readonly string[]): string[] {
  const stop = `the campaign stops until Karim decides, recorded in ${MEMORY_DECISIONS_FILE}`;
  return records.flatMap(({ path, record }) => {
    if (record.providedStack === undefined || decided.includes(path)) return [];
    const memory = record.providedStack.memory;
    if (memory === undefined) return [`${path}: the memory of a framed run was not measured (no reading): ${stop}`];
    if (!wellFormed(memory)) return [`${path}: the memory reading of a framed run is malformed: ${stop}`];
    if (memory.status === "unmeasured") return [`${path}: the memory of a framed run was not measured (${memory.reason}): ${stop}`];
    if (memory.oom) return [`${path}: out of memory during a framed run (VM ${memory.vmOomKills}, containers ${memory.containerOoms.length === 0 ? "none" : memory.containerOoms.join(", ")}): ${stop}`];
    return [];
  });
}

// Un relevé versionné qui n'a pas la forme écrite par memoryEvents ne vaut
// pas « sans OOM » (relecture Gemini de #330).
function wellFormed(memory: unknown): memory is MemoryEvents {
  if (typeof memory !== "object" || memory === null) return false;
  const reading = memory as Record<string, unknown>;
  const names = Array.isArray(reading["containerOoms"]) && reading["containerOoms"].every((name) => typeof name === "string");
  if (reading["status"] === "unmeasured") return names && typeof reading["reason"] === "string" && reading["reason"] !== "";
  if (reading["status"] !== "measured") return false;
  const count = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
  const pressure = reading["pressure"] as Record<string, unknown> | undefined;
  const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;
  return names && typeof reading["oom"] === "boolean" && count(reading["vmOomKills"]) && typeof pressure === "object" && pressure !== null && ["someAvg10Max", "fullAvg10Max", "someStallUs", "fullStallUs"].every((key) => number(pressure[key]));
}
