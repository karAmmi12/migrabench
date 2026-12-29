// Ce qu'agent-run demande à la machine : Git et GitHub, Docker, la pile, le
// verrou du banc, l'horloge, les signaux et l'état d'un lancement en cours.
// L'hôte réel est runner/agent-run/real-host.ts ; les tests en donnent un
// factice, qui note chaque action sans rien lancer.
import type { SourceFile } from "../../scripts/legacy-copy.ts";
import type { BenchFailureReason, FramingFiles, FramingKit, Kit, ModelServer } from "../../score/configuration.ts";
import type { GatewayRules } from "../agents/gateway/gateway.ts";
import type { ModelServerFacts } from "./model-server.ts";
import type { DockerVm } from "../../score/kit-campaign.ts";
import type { StackDocker } from "../provided-stack/stack.ts";
import type { CheckDocker } from "./stack-checks.ts";
import type { MemoryEvents } from "./memory-events.ts";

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
  benchFailure?: { reason: Extract<BenchFailureReason, "bench-lock-lost" | "docker-unresponsive" | "gateway-lost" | "model-server-unavailable" | "model-server-lost">; detail: string };
  // Serveur de modèle tombé (#236, C3) : son journal, relevé à part, et la
  // mémoire disponible ; sans journal, le run compte.
  modelServerLost?: { logPath?: string; availableMemoryBytes: number };
  // Mémoire disponible au plus bas relevé pendant l'agent d'un accès local.
  minAvailableMemoryBytes?: number;
  loadEnd: MachineLoad;
  // La pile fournie arrêtée ou disparue pendant l'agent (#311) : « pile
  // perdue », le run est compté sans relance.
  providedStackLost?: string;
  // L'état de la pile ne se lit pas : « inconnu », jamais « non perdue ».
  providedStackLostUnknown?: string;
  // Arrêts pour mémoire et pression mémoire de la VM pendant l'agent (#330).
  providedStackMemory?: MemoryEvents;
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
  // Agent derrière la passerelle (#236) : ses conteneurs, et les fichiers que
  // le banc en relève.
  gateway?: { name: string; network: string; logPath: string };
  rolloutPath?: string;
  modelServer?: ModelServer;
  // La pile fournie (#311) : ses conteneurs, le réseau du run, le dossier de
  // l'hôte qui reçoit son journal d'accès, et le relevé de ses contrôles.
  providedStack?: { names: string[]; network: string; logDir: string; reportPath: string };
  // Lancement cadré (#312) : le kit de cadrage, le relevé conforme des
  // conditions, le journal de la passerelle du prompt minimal (leur texte
  // expurgé : --recover ne dépend d'aucun fichier temporaire), et la version de
  // l'outil que montrent les sessions des runs sans cadrage (cas 5). Sans
  // `kit` : le témoin de compte, contrôlé sans être cadré.
  framing?: { kit?: FramingKit; conditions: string; probe: string; sessionVersion: string };
  agent?: AgentFacts;
}

// Un relevé refusé versionné, avec le journal de sa sonde s'il est à côté.
export interface RefusedReading {
  path: string;
  text: string;
  probeGateway?: string;
}

// Un relevé de conditions refusé, à publier sur sa branche (#312, cas 8).
export interface Refusal {
  branch: string;
  title: string;
  body: string;
  // Chemin depuis la racine du dépôt, et contenu.
  files: Readonly<Record<string, string>>;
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
    // Les fichiers du kit de cadrage suivis par Git, par leur sha256
    // (score/configuration-git.ts) ; lève si l'arbre en diffère.
    framingFiles(): FramingFiles;
    // Les relevés refusés versionnés sur origin/main, et les branches
    // `conditions/…`, locales ou distantes, dont la PR n'est pas fusionnée.
    // Lève si GitHub ne répond pas (#312, cas 8).
    refusedReadings(): RefusedReading[];
    pendingRefusals(): string[];
    // Les runs et interruptions cadrés qui montrent un autre modèle ou une
    // autre version de l'outil, sur toute branche.
    framedDeviations(): string[];
    // Commite les fichiers sur une branche neuve depuis origin/main, sans
    // toucher à l'arbre de travail, la pousse et ouvre sa PR ; gardés d'abord
    // sur la machine, où ils bloquent aussi.
    publishRefusal(refusal: Refusal): void;
  };
  docker: {
    image(name: string): Promise<{ present: boolean; id?: string; dockerfileDigest?: string }>;
    build(image: string, dockerfileDir: string, labels: Readonly<Record<string, string>>): Promise<void>;
    // Construction depuis un contexte hors du dépôt (pile fournie, #311).
    buildContext(image: string, contextDir: string, dockerfile: string): Promise<void>;
    removeImage(image: string): Promise<void>;
    version(image: string, command: readonly string[]): Promise<string>;
    // VM de Docker : mémoire en octets et processeurs (`docker info`), et
    // plateforme du serveur (`docker version`). `ncpu` est absent s'il ne se
    // lit pas.
    vm(): Promise<DockerVm>;
    // Fait tourner un conteneur : la VM de Docker sort de veille, ce que
    // `docker info` ne suffit pas à faire.
    wake(): Promise<void>;
    probe(args: string[]): Promise<{ code: number; output: string }>;
    benchContainers(): Promise<string[]>;
    runAgent(launch: AgentLaunch): Promise<AgentExit>;
    remove(name: string): Promise<void>;
    // La passerelle du banc, sur un réseau interne neuf et le réseau de
    // Docker ; son journal ; son retrait avec le réseau.
    startGateway(name: string, network: string, rules: GatewayRules): Promise<void>;
    gatewayRunning(name: string): Promise<boolean>;
    gatewayLog(name: string): Promise<string | undefined>;
    // Rend le motif de l'échec si le réseau reste après `docker network rm`
    // (relecture Gemini de #330) ; rien s'il n'existe plus.
    removeGateway(name: string, network: string): Promise<string | undefined>;
    removeNetwork(network: string): Promise<string | undefined>;
    // Conteneurs et réseaux nommés `agent-run-…` : restes d'un lancement tué
    // avant d'écrire son état, lus sous le verrou du banc.
    launchContainers(): Promise<string[]>;
    launchNetworks(): Promise<string[]>;
    // Les fichiers `.jsonl` d'un dossier d'un conteneur arrêté, bout à bout.
    sessionFiles(container: string, directory: string): Promise<string | undefined>;
  };
  // Serveur de modèle local (Ollama), à son adresse sur l'hôte.
  modelServer: {
    // Adresse vue de la passerelle.
    upstream(): string;
    port(): string;
    load(model: string): Promise<void>;
    unload(model: string): Promise<void>;
    facts(): Promise<ModelServerFacts>;
    alive(): Promise<boolean>;
    // Le modèle répond-il encore à une génération d'un jeton ?
    generates(model: string): Promise<boolean>;
    // Fin du journal du serveur ; absent s'il ne se lit pas.
    log(): string | undefined;
    availableMemory(): number;
  };
  stack: { stop(): Promise<void>; up(): Promise<void> };
  // Conteneurs de la pile fournie (#311).
  providedStack: StackDocker & CheckDocker;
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
  wait(ms: number): Promise<void>;
  // Dossier neuf, hors du dépôt et de $HOME.
  temp(prefix: string): string;
  state: { read(): RunState | undefined; write(state: RunState): void; clear(): void };
  // Période du contrôle du verrou du banc pendant l'agent ; 30 s à défaut.
  lockCheckMs?: number;
}
