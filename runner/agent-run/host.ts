// Ce qu'agent-run demande à la machine : Git et GitHub, Docker, la pile, le
// verrou du banc, l'horloge, les signaux et l'état d'un lancement en cours.
// L'hôte réel est runner/agent-run/real-host.ts ; les tests en donnent un
// factice, qui note chaque action sans rien lancer.
import type { SourceFile } from "../../scripts/legacy-copy.ts";
import type { Kit } from "../../score/configuration.ts";
import type { DockerVm } from "../../score/kit-campaign.ts";

export interface MachineLoad {
  // Charge moyenne sur 1, 5 et 15 minutes (os.loadavg).
  loadAverage: number[];
  freeMemoryBytes: number;
  totalMemoryBytes: number;
}

export interface AgentExit {
  exitCode: number;
  stoppedAtCeiling: boolean;
  oomKilled: boolean;
  // Le démon Docker n'a pas répondu à une commande bornée (#118).
  dockerFailure?: string;
}

export interface AgentLaunch {
  args: string[];
  container: string;
  workDir: string;
  // Sortie standard de l'agent : son journal. Sortie d'erreur à part.
  journalPath: string;
  stderrPath: string;
  ceilingMs: number;
  // Interruption ou panne du banc : le conteneur est supprimé aussitôt.
  abort: AbortSignal;
}

// Ce qui suit l'agent, gardé pour finir le run même si agent-run est tué
// après la fin de l'agent (D2, D3 de la revue de #234).
export interface AgentFacts {
  exit: AgentExit;
  endedAt: string;
  slept: boolean;
  interruption?: string;
  benchFailure?: { reason: "bench-lock-lost" | "docker-unresponsive"; detail: string };
  loadEnd: MachineLoad;
}

// Lancement en cours, écrit avant l'agent et effacé après le commit : un
// état qui reste désigne un lancement sans relevé (D3).
export interface RunState {
  configuration: string;
  configurationPath: string;
  run: string;
  mode: "counted" | "control";
  phase: "agent" | "finishing";
  container: string;
  workDir: string;
  journalPath: string;
  stderrPath?: string;
  isolationPath?: string;
  startedAt: string;
  runDir: string;
  recordDir: string;
  kit: Kit;
  toolVersion: string;
  benchCommit: string;
  image: string;
  imageId?: string;
  dockerfileDigest?: string;
  ceilingMs?: number;
  memoryBytes?: number;
  pidsLimit?: number;
  dockerVm?: DockerVm;
  loadStart?: MachineLoad;
  agent?: AgentFacts;
}

export type LockTaken = { ok: true; held: () => boolean; release: () => void } | { ok: false; message: string };

export interface UsedRuns {
  // Noms des runs des branches distantes et des PR de la configuration.
  names: string[];
  // PR ouvertes de la configuration : leur issue n'est pas encore fusionnée.
  open: number;
  // PR fermées sans fusion : un run écarté (B2).
  closedUnmerged: string[];
}

export interface Host {
  root: string;
  env: Readonly<Record<string, string | undefined>>;
  now(): Date;
  // Une ligne pour Karim ; jamais fatale (terminal fermé).
  print(line: string): void;
  // Copie expurgée du legacy (scripts/legacy-copy.ts).
  legacyCopy(): SourceFile[];
  repo: {
    dirty(): string[];
    head(): string;
    // origin/main, après `git fetch`.
    originMain(): string;
    usedRunNames(configuration: string): UsedRuns;
    // Branche neuve, commit vide poussé, PR en brouillon (B2).
    startBranch(branch: string, title: string): void;
    // Ajoute les chemins (fichiers ignorés compris), commite, et rend le commit.
    commit(paths: readonly string[], message: string): string;
    push(): void;
  };
  docker: {
    image(name: string): Promise<{ present: boolean; id?: string; dockerfileDigest?: string }>;
    build(image: string, dockerfileDir: string, labels: Readonly<Record<string, string>>): Promise<void>;
    version(image: string, command: readonly string[]): Promise<string>;
    // VM de Docker : mémoire en octets (`docker info`) et plateforme du
    // serveur (`docker version`).
    vm(): Promise<DockerVm>;
    probe(args: string[]): Promise<{ code: number; output: string }>;
    benchContainers(): Promise<string[]>;
    runAgent(launch: AgentLaunch): Promise<AgentExit>;
    remove(name: string): Promise<void>;
  };
  stack: { stop(): Promise<void>; up(): Promise<void> };
  lock: { acquire(): LockTaken };
  machine: {
    load(): MachineLoad;
    pmsetLog(): string;
    // Empêche la veille tant que la fonction rendue n'est pas appelée.
    keepAwake(): () => void;
    home: string;
    user: string;
    host: string;
  };
  signals: { listen(handler: (signal: NodeJS.Signals) => void): () => void };
  // Dossier neuf, hors du dépôt et de $HOME.
  temp(prefix: string): string;
  state: { read(): RunState | undefined; write(state: RunState): void; clear(): void };
  // Période du contrôle du verrou du banc pendant l'agent ; 30 s à défaut.
  lockCheckMs?: number;
}
