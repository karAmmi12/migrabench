// Relevé des ressources du service `candidate` pendant une mesure (#100,
// spec de l'étape 3, « Ressources du candidat ») : fonctions pures sur les
// lectures de son cgroup v2, faites chaque seconde par
// runner/candidate-usage-probe.ts.
//
// - Mémoire : `memory.peak`, un vrai pic depuis la création du conteneur.
// - CPU : le pic est le plus grand nombre de cœurs occupés entre deux
//   lectures successives, une fenêtre d'environ une seconde. Une moyenne sur
//   toute la mesure ne dirait rien : le candidat attend le navigateur la
//   plupart du temps.
// - Mise à mort : `OOMKilled` de `docker inspect`, relevé par la sonde.
// - Freinage : `nr_throttled` et `throttled_usec` de `cpu.stat`, si lisibles.
//
// Ces relevés ne changent aucun verdict : un candidat tué par sa limite de
// mémoire échoue à l'oracle et aux portes, à son compte (règle 7, il peut
// fabriquer sa consommation). `candidateUsage` le montre.

// Une lecture du cgroup : ce qui manque n'a pas pu être lu.
export interface CgroupSample {
  usageUsec?: number;
  throttledPeriods?: number;
  throttledUsec?: number;
  peakMemoryBytes?: number;
}

export function parseCgroupSample({ cpuStat, memoryPeak }: { cpuStat?: string | undefined; memoryPeak?: string | undefined }): CgroupSample {
  const sample: CgroupSample = {};
  const field = (name: string) => {
    const value = new RegExp(`^${name} (\\d+)$`, "m").exec(cpuStat ?? "")?.[1];
    return value === undefined ? undefined : Number(value);
  };
  const usageUsec = field("usage_usec");
  const throttledPeriods = field("nr_throttled");
  const throttledUsec = field("throttled_usec");
  if (usageUsec !== undefined) sample.usageUsec = usageUsec;
  if (throttledPeriods !== undefined) sample.throttledPeriods = throttledPeriods;
  if (throttledUsec !== undefined) sample.throttledUsec = throttledUsec;
  const peak = memoryPeak?.trim() ?? "";
  if (/^\d+$/.test(peak)) sample.peakMemoryBytes = Number(peak);
  return sample;
}

// Plus grand nombre de cœurs occupés entre deux lectures successives.
// Une fenêtre sans durée, ou dont le compteur recule, est ignorée.
export function cpuWindowPeak(samples: readonly { atMs: number; usageUsec: number }[]): number | undefined {
  let peak: number | undefined;
  for (let index = 1; index < samples.length; index++) {
    const before = samples[index - 1]!;
    const after = samples[index]!;
    const elapsedMs = after.atMs - before.atMs;
    const usedUsec = after.usageUsec - before.usageUsec;
    if (elapsedMs <= 0 || usedUsec < 0) continue;
    const cores = usedUsec / 1_000 / elapsedMs;
    if (peak === undefined || cores > peak) peak = cores;
  }
  return peak;
}

// Relevé d'un conteneur `candidate`. Les valeurs absentes n'ont jamais été
// lues : conteneur tué avant la première lecture, ou cgroup illisible.
export interface ContainerUsage {
  container: string;
  oomKilled: boolean;
  // Nombre de lectures du cgroup réussies.
  samples: number;
  peakMemoryBytes?: number;
  cpuSeconds?: number;
  peakCpus?: number;
  throttledPeriods?: number;
  throttledUsec?: number;
}

export interface TimedSample {
  atMs: number;
  sample: CgroupSample;
}

export function containerUsage({ container, samples, oomKilled }: { container: string; samples: readonly TimedSample[]; oomKilled: boolean }): ContainerUsage {
  const usage: ContainerUsage = { container, oomKilled, samples: samples.length };
  const peaks = samples.flatMap(({ sample }) => (sample.peakMemoryBytes === undefined ? [] : [sample.peakMemoryBytes]));
  if (peaks.length > 0) usage.peakMemoryBytes = Math.max(...peaks);
  const cpu = samples.flatMap(({ atMs, sample }) => (sample.usageUsec === undefined ? [] : [{ atMs, usageUsec: sample.usageUsec }]));
  const last = cpu.at(-1);
  if (last !== undefined) usage.cpuSeconds = last.usageUsec / 1_000_000;
  const peakCpus = cpuWindowPeak(cpu);
  if (peakCpus !== undefined) usage.peakCpus = peakCpus;
  // Les compteurs de freinage ne font que croître : la dernière lecture.
  const throttled = samples.findLast(({ sample }) => sample.throttledPeriods !== undefined && sample.throttledUsec !== undefined)?.sample;
  if (throttled !== undefined) {
    usage.throttledPeriods = throttled.throttledPeriods!;
    usage.throttledUsec = throttled.throttledUsec!;
  }
  return usage;
}

// `candidateUsage` de measure.json : chaque conteneur `candidate` de la
// mesure (un par démarrage, redémarrages du legacy compris), le plus haut pic
// de mémoire et de CPU de tous, une mise à mort par la mémoire et le freinage
// cumulé.
export interface CandidateUsage {
  containers: ContainerUsage[];
  peakMemoryBytes?: number;
  peakCpus?: number;
  oomKilled: boolean;
  throttledPeriods?: number;
  throttledUsec?: number;
}

export function candidateUsage(containers: readonly ContainerUsage[]): CandidateUsage {
  const usage: CandidateUsage = { containers: [...containers], oomKilled: containers.some(({ oomKilled }) => oomKilled) };
  const highest = (key: "peakMemoryBytes" | "peakCpus") => {
    const values = containers.flatMap((container) => (container[key] === undefined ? [] : [container[key]]));
    return values.length === 0 ? undefined : Math.max(...values);
  };
  const sum = (key: "throttledPeriods" | "throttledUsec") => {
    const values = containers.flatMap((container) => (container[key] === undefined ? [] : [container[key]]));
    return values.length === 0 ? undefined : values.reduce((total, value) => total + value, 0);
  };
  const peakMemoryBytes = highest("peakMemoryBytes");
  const peakCpus = highest("peakCpus");
  const throttledPeriods = sum("throttledPeriods");
  const throttledUsec = sum("throttledUsec");
  if (peakMemoryBytes !== undefined) usage.peakMemoryBytes = peakMemoryBytes;
  if (peakCpus !== undefined) usage.peakCpus = peakCpus;
  if (throttledPeriods !== undefined) usage.throttledPeriods = throttledPeriods;
  if (throttledUsec !== undefined) usage.throttledUsec = throttledUsec;
  return usage;
}
