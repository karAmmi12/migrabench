// Hôte factice d'agent-run : chaque action sur Git, Docker, la pile et le
// verrou du banc est notée dans `calls`, sans rien lancer. Le dépôt est un
// dossier temporaire ; l'agent est une fonction qui écrit son journal et sa
// livraison, et peut attendre un signal.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EXPANDED_WAR_FILE } from "../../../runner/agent-run/stack-checks.ts";
import type { AgentExit, Host, MachineLoad, Refusal, RunState } from "../../../runner/agent-run/host.ts";
import type { ModelServerFacts } from "../../../runner/agent-run/model-server.ts";
import { cited, sha256 } from "../../../shared/digest.ts";
import type { DockerVm } from "../../../score/kit-campaign.ts";
import type { ConfigurationFile, FramingFiles } from "../../../score/configuration.ts";
import { RELAY_LOG } from "../../score/relay-fixtures.ts";
import { configurationFile, DOCKER_VM_OF_04_12, TRIAL_JOURNAL } from "../../score/agent-records.ts";

export const TOKEN = "sk-ant-oat01-fake-token-of-the-test";
export const ACCOUNT = "campaign.account@example.invalid";
export const LEGACY = [
  { path: "pom.xml", content: "<project/>\n" },
  { path: "src/main/webapp/index.jsp", content: "<p>legacy</p>\n" },
];
export const PROMPT = "Migrez l'application.\n";
export const BRIEF = "# Brief\n\nLivrez dans nouvelle-application/.\n";
export const ID = "claude-code-without-framing";
export const DIRECTORY = `candidates/${ID}`;

export interface AgentScript {
  // Ce que l'agent écrit dans /work et dans son journal.
  journal?: string;
  // Sortie d'erreur de l'agent (journal d'Antigravity CLI, #235).
  stderr?: string;
  files?: Record<string, string>;
  exit?: Partial<AgentExit>;
  // Pendant l'agent : un signal, une perte du verrou, ou l'attente du plafond.
  during?: (host: FakeHost) => void;
}

export interface FakeHost extends Host {
  calls: string[];
  printed: string[];
  waits: number[];
  refusals: Refusal[];
  emit(signal: NodeJS.Signals): void;
  lockLost: boolean;
  dispose(): void;
}

export function copyDigestOf(files: readonly { path: string; content: string }[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return cited(sha256(JSON.stringify(sorted.map((file) => [file.path, file.content]))));
}

export const DEV_KIT = { prompt: cited(sha256(PROMPT)), brief: cited(sha256(BRIEF)), copyDigest: copyDigestOf(LEGACY) };

export function configuration(overrides: Partial<ConfigurationFile> = {}): ConfigurationFile {
  const { campaign: _, ...file } = configurationFile(ID, DIRECTORY, "", {}, { kit: DEV_KIT, ...overrides });
  return file as ConfigurationFile;
}

export interface FakeOptions {
  env?: Record<string, string>;
  dirty?: string[];
  head?: string;
  originMain?: string;
  image?: { present: boolean; dockerfileDigest?: string };
  usedRunNames?: { names: string[]; open: number; closedUnmerged?: string[] };
  lockHeld?: boolean;
  probeCode?: number;
  slept?: boolean;
  toolVersion?: string;
  agent?: AgentScript;
  state?: RunState;
  vm?: DockerVm;
  // Agent derrière la passerelle (#236).
  gatewayLog?: string;
  gatewayDown?: boolean;
  rollout?: string;
  modelServer?: Partial<ModelServerFacts>;
  serverLog?: string;
  serverDown?: boolean;
  serverGenerates?: boolean;
  sessionFilesFail?: boolean;
  wakeFails?: boolean;
  // Pile fournie (#311) : remplace des méthodes du Docker factice de la pile.
  providedStack?: Partial<Host["providedStack"]>;
  // Plateforme de la machine : celle de la campagne, un Mac, par défaut.
  platform?: NodeJS.Platform;
  // Conteneurs et réseaux nommés `agent-run-…` restés sur Docker, et l'échec
  // du retrait d'un réseau (relecture Gemini de #330).
  launchLeftovers?: { containers: string[]; networks: string[] };
  networkRemoval?: string;
  // Lancement cadré (#312) : le journal de la passerelle de chaque essai du
  // prompt minimal, dans l'ordre (le dernier se répète) ; une erreur lève au
  // démarrage de sa passerelle.
  minimalPrompt?: (string | Error)[];
  framingFiles?: FramingFiles;
  refusedReadings?: { path: string; text: string }[];
  pendingRefusals?: string[];
  substitutedFramedRuns?: string[];
  githubDown?: boolean;
  publishFails?: boolean;
}

// VM de Docker relevée le 04/12 sur la machine de campagne (`docker info`,
// `docker version`).
export const VM_OF_04_12: DockerVm = { memoryBytes: DOCKER_VM_OF_04_12.vmMemoryBytes, desktop: DOCKER_VM_OF_04_12.desktop };

// Le fichier de campagne du kit, avec un ordre de phase D de la forme
// contrôlée (G6 de la revue de #237) : cinq références, les N rangs de la
// configuration du test entre elles.
export function kitCampaignText(n: number): string {
  const ranks = Array.from({ length: n }, (_, index) => ({ configuration: ID, rank: index + 1 }));
  const phaseD = [{ reference: 1 }, ...ranks, { reference: 2 }, { reference: 3 }, { reference: 4 }, { reference: 5 }];
  return JSON.stringify({ format: "kit-campaign/1", ceilingMs: 3_600_000, n, dockerVm: VM_OF_04_12, phaseD });
}

export function fakeHost(options: FakeOptions = {}): FakeHost {
  const root = mkdtempSync(join(tmpdir(), "mb-agent-run-repo-"));
  const temps: string[] = [root];
  const listeners = new Set<(signal: NodeJS.Signals) => void>();
  const calls: string[] = [];
  const printed: string[] = [];
  const waits: number[] = [];
  const refusals: Refusal[] = [];
  let probed = 0;
  const minimalPrompt = () => options.minimalPrompt?.[Math.min(probed, options.minimalPrompt.length) - 1];
  const github = () => {
    if (options.githubDown === true) throw new Error("gh: could not resolve host github.com");
  };
  let state = options.state;
  let clock = Date.parse("2026-12-10T08:00:00Z");
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  write("runner/agents/claude-code/Dockerfile", "FROM node\n");
  write("runner/agents/codex/Dockerfile", "FROM node\n");
  write("runner/agents/antigravity-cli/Dockerfile", "FROM node\n");
  write("runner/agents/gateway/Dockerfile", "FROM node\n");
  write("prompts/as-is/prompt.md", PROMPT);
  write("prompts/as-is/brief.md", BRIEF);
  write("prompts/as-is/campaign.json", kitCampaignText(3));
  write("fixtures/dev-kit/prompt.md", PROMPT);
  write("fixtures/dev-kit/brief.md", BRIEF);
  write(`results/configurations/${ID}.json`, `${JSON.stringify(configuration(), null, 2)}\n`);
  const dockerfileDigest = cited(sha256("FROM node\n"));
  const host: FakeHost = {
    root,
    env: options.env ?? { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT },
    calls,
    printed,
    waits,
    refusals,
    lockLost: false,
    now: () => new Date((clock += 1000)),
    print: (line) => void printed.push(line),
    legacyCopy: () => LEGACY,
    repo: {
      dirty: () => options.dirty ?? [],
      head: () => options.head ?? "c0ffee",
      originMain: () => options.originMain ?? options.head ?? "c0ffee",
      usedRunNames: () => ({ names: [], open: 0, closedUnmerged: [], ...options.usedRunNames }),
      startBranch: (branch, title) => void calls.push(`git start ${branch} ${title}`),
      commit: (paths, message) => {
        calls.push(`git commit ${message} :: ${[...paths].sort().join(" ")}`);
        return "abc1234";
      },
      push: () => void calls.push("git push"),
      framingFiles: () => options.framingFiles ?? { skills: {}, providedStack: {} },
      refusedReadings: () => (github(), options.refusedReadings ?? []),
      pendingRefusals: () => (github(), [...(options.pendingRefusals ?? []), ...refusals.map(({ branch }) => branch)]),
      substitutedFramedRuns: () => options.substitutedFramedRuns ?? [],
      publishRefusal: (refusal) => {
        calls.push(`git refusal ${refusal.branch}`);
        refusals.push(refusal);
        if (options.publishFails === true) throw new Error("git push failed (128): could not read from remote repository");
      },
    },
    docker: {
      image: async () => options.image ?? { present: true, id: "sha256:image-of-the-test", dockerfileDigest },
      build: async (image) => void calls.push(`docker build ${image}`),
      buildContext: async (image) => void calls.push(`docker build ${image}`),
      removeImage: async (image) => void calls.push(`docker rmi ${image}`),
      version: async () => options.toolVersion ?? "2.1.332 (Claude Code)",
      vm: async () => options.vm ?? VM_OF_04_12,
      wake: async () => {
        calls.push("docker wake");
        if (options.wakeFails === true) throw new Error("no container runs");
      },
      probe: async (args) => {
        calls.push(`docker probe ${args.join(" ")}`);
        return { code: options.probeCode ?? 0, output: `ok absent: ${root}\nok absent: /Users/someone\n` };
      },
      benchContainers: async () => [],
      runAgent: async ({ args, container, workDir, journalPath, stderrPath, ceilingMs, abort }) => {
        if (container.endsWith("-conditions")) {
          calls.push(`docker conditions ${args.join(" ")} :: ${readdirSync(workDir).join(" ")}`);
          return { exitCode: 0, stoppedAtCeiling: false, oomKilled: false };
        }
        calls.push(`docker run ${args.join(" ")}`);
        const script = options.agent ?? {};
        for (const [path, content] of Object.entries(script.files ?? { "nouvelle-application/package.json": "{}\n" })) {
          mkdirSync(dirname(join(workDir, path)), { recursive: true });
          writeFileSync(join(workDir, path), content);
        }
        writeFileSync(journalPath, script.journal ?? TRIAL_JOURNAL);
        if (script.stderr !== undefined) writeFileSync(stderrPath, script.stderr);
        script.during?.(host);
        const stopped = abort.aborted;
        return { exitCode: stopped ? 143 : 0, stoppedAtCeiling: false, oomKilled: false, ...script.exit, ceilingMs } as AgentExit & { ceilingMs: number };
      },
      remove: async (name) => void calls.push(`docker rm ${name}`),
      startGateway: async (name, network, rules) => {
        calls.push(`gateway start ${name} ${network} ${JSON.stringify(rules.connect)}`);
        if (!name.endsWith("-conditions-gateway")) return;
        probed += 1;
        const log = minimalPrompt();
        if (log instanceof Error) throw log;
      },
      gatewayRunning: async () => options.gatewayDown !== true,
      gatewayLog: async (name) => (name.endsWith("-conditions-gateway") ? (minimalPrompt() as string | undefined) : "gatewayLog" in options ? options.gatewayLog : RELAY_LOG),
      removeGateway: async (name) => (calls.push(`gateway remove ${name}`), options.networkRemoval),
      removeNetwork: async (name) => (calls.push(`network rm ${name}`), options.networkRemoval),
      launchContainers: async () => options.launchLeftovers?.containers ?? [],
      launchNetworks: async () => options.launchLeftovers?.networks ?? [],
      sessionFiles: async () => {
        if (options.sessionFilesFail === true) throw new Error("EISDIR");
        return options.rollout;
      },
    },
    modelServer: {
      upstream: () => "http://host.docker.internal:11434",
      port: () => "11434",
      load: async (model) => void calls.push(`model load ${model}`),
      unload: async (model) => void calls.push(`model unload ${model}`),
      facts: async () => (calls.push("model facts"), { version: "0.16.2", models: [], loaded: [], log: "Ollama cloud disabled: true", availableMemoryBytes: 10 ** 10, ...options.modelServer }),
      alive: async () => options.serverDown !== true,
      generates: async () => options.serverGenerates === true,
      log: () => options.serverLog,
      availableMemory: () => 4321,
    },
    stack: {
      stop: async () => void calls.push("stack stop"),
      up: async () => void calls.push("stack up"),
    },
    providedStack: {
      imageId: async (name) => `sha256:${name}`,
      run: async (args) => (calls.push(`provided run ${args[args.indexOf("--name") + 1]}`), { code: 0, output: "" }),
      exec: async (name) => (calls.push(`provided exec ${name}`), { code: 0, output: "" }),
      state: async () => ({ running: true, oomKilled: false, networks: [] }),
      remove: async (name) => void calls.push(`provided rm ${name}`),
      labeled: async () => [],
      sleep: async () => undefined,
      networks: async () => [],
      env: async () => [],
      // Le WAR déplié de l'application, que les contrôles exigent d'avoir lu.
      diff: async (name) => (name.endsWith("-application") ? `A ${EXPANDED_WAR_FILE}\n` : ""),
      copyOut: async (name, path) => [{ source: `${name}:${path}`, content: "<web-app/>" }],
      networkInternal: async () => true,
      ...options.providedStack,
    },
    lock: {
      acquire: () => {
        calls.push("lock acquire");
        if (options.lockHeld === true) return { ok: false, message: "held by measure" };
        return { ok: true, held: () => !host.lockLost, release: () => void calls.push("lock release") };
      },
    },
    machine: {
      load: (): MachineLoad => ({ loadAverage: [1, 1, 1], freeMemoryBytes: 1024, totalMemoryBytes: 2048 }),
      pmsetLog: () => (options.slept === true ? "2026-12-10 09:00:30 +0100 Sleep               \tEntering Sleep state due to 'Clamshell Sleep'\n" : ""),
      keepAwake: () => () => undefined,
      platform: options.platform ?? "darwin",
      home: "/Users/someone",
      user: "someone",
      host: "workstation-of-someone",
    },
    signals: {
      listen: (handler) => {
        listeners.add(handler);
        return () => void listeners.delete(handler);
      },
    },
    wait: async (ms) => void waits.push(ms),
    temp: (prefix) => {
      const dir = mkdtempSync(join(tmpdir(), prefix));
      temps.push(dir);
      return dir;
    },
    state: {
      read: () => state,
      write: (next) => {
        state = next;
      },
      clear: () => {
        state = undefined;
      },
    },
    lockCheckMs: 5,
    emit: (signal) => {
      for (const listener of [...listeners]) listener(signal);
    },
    dispose: () => {
      for (const dir of temps) rmSync(dir, { recursive: true, force: true });
    },
  };
  return host;
}

export function readJson<T>(host: Host, path: string): T {
  return JSON.parse(readFileSync(join(host.root, path), "utf8")) as T;
}
