// Sonde des ressources du service `candidate` (#100) : de son démarrage à
// son arrêt, elle lit chaque seconde le cgroup v2 du conteneur, puis relève à
// son arrêt `OOMKilled` par `docker inspect`. Un conteneur par démarrage : la
// pile recréée par une porte recrée aussi le candidat, et chaque conteneur a
// son propre cgroup, donc son propre pic. Le calcul est dans
// runner/candidate-usage.ts.
//
// La lecture passe par `docker exec … cat`, comme l'étalonnage (#72) : le
// cgroup du conteneur n'est pas lisible depuis l'hôte sous Docker Desktop.
// Une lecture qui échoue (conteneur arrêté, tué, mesure interrompue) est
// ignorée : la sonde ne fait jamais échouer une mesure. Le candidat peut
// figer sa lecture (SIGSTOP sur le `cat`) : au délai, le démon est interrogé
// seul (#118, `daemonCheck`). Lui seul muet arrête la mesure, invalide, comme
// un `docker inspect` sans réponse.
import { spawnCommand } from "../shared/process.ts";
import { type ContainerUsage, containerUsage, parseCgroupSample, type TimedSample } from "./candidate-usage.ts";

// Intervalle des lectures, paramètre déclaré du banc : la fenêtre du pic de
// CPU (décision de Karim du 02/12).
export const SAMPLE_INTERVAL_MS = 1_000;

const READ = ["cat", "/sys/fs/cgroup/cpu.stat", "/sys/fs/cgroup/memory.peak"];

export interface CandidateUsageProbe {
  // Conteneur démarré : les lectures commencent.
  begin(container: string): void;
  // Avant l'arrêt ou le remplacement du conteneur : dernière lecture,
  // `OOMKilled`, et le relevé du conteneur est gardé. `immediately` : mesure
  // interrompue (#71), sans dernière lecture, le conteneur est tué sans
  // attendre.
  end(options?: { immediately?: boolean }): Promise<void>;
  containers(): ContainerUsage[];
}

export function candidateUsageProbe({ intervalMs = SAMPLE_INTERVAL_MS }: { intervalMs?: number } = {}): CandidateUsageProbe {
  const recorded: ContainerUsage[] = [];
  interface Watched {
    container: string;
    samples: TimedSample[];
    timer?: NodeJS.Timeout;
    reading?: Promise<void>;
  }
  let current: Watched | undefined;

  const read = async (watched: Watched): Promise<void> => {
    try {
      const { stdout } = await spawnCommand("docker", ["exec", watched.container, ...READ], { allowFailure: true, daemonCheck: true });
      const lines = stdout.trim().split("\n");
      // cpu.stat, puis memory.peak : un nombre seul sur la dernière ligne.
      const last = lines.at(-1) ?? "";
      const memoryPeak = /^\d+$/.test(last) ? last : undefined;
      const sample = parseCgroupSample({ cpuStat: stdout, memoryPeak });
      if (Object.keys(sample).length > 0) watched.samples.push({ atMs: Date.now(), sample });
    } catch {
      // Lecture refusée (mesure interrompue) : ignorée.
    }
  };

  const schedule = (watched: Watched): void => {
    watched.timer = setTimeout(() => {
      watched.reading = read(watched).then(() => {
        if (current === watched) schedule(watched);
      });
    }, intervalMs);
    watched.timer.unref();
  };

  return {
    begin(container) {
      if (container === "") return;
      // Un conteneur pas encore clos perdrait ses lectures et son OOMKilled :
      // stopCandidate clôt toujours le relevé avant le démarrage suivant.
      if (current !== undefined) throw new Error(`The usage of candidate container ${current.container} was not ended before ${container} started`);
      const watched: Watched = { container, samples: [] };
      current = watched;
      watched.reading = read(watched).then(() => {
        if (current === watched) schedule(watched);
      });
    },
    async end({ immediately = false } = {}) {
      const watched = current;
      if (watched === undefined) return;
      current = undefined;
      clearTimeout(watched.timer);
      await watched.reading;
      if (!immediately) await read(watched);
      let oomKilled = false;
      try {
        const { code, stdout } = await spawnCommand("docker", ["inspect", "--format", "{{.State.OOMKilled}}", watched.container], { allowFailure: true });
        oomKilled = code === 0 && stdout.trim() === "true";
      } catch {
        // Inspection refusée (mesure interrompue) : rien n'est affirmé.
      }
      recorded.push(containerUsage({ container: watched.container, samples: watched.samples, oomKilled }));
    },
    containers: () => [...recorded],
  };
}
