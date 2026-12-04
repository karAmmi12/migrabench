// `migrabench agent-run` : un run d'agent de bout en bout (spec de l'étape 6,
// « `migrabench agent-run` », étapes 0 à 9 ; revue de conception de #234,
// validée par Karim le 04/12). Lancé par Karim sur son Mac, jamais par la CI
// ni par une session d'agent : les secrets restent dans son shell, lus par
// leur seul nom.
//
// Deux modes (A1) :
// - compté : `agent-run <configuration> <run>`, configuration
//   results/configurations/<configuration>.json, kit prompts/as-is/ (plafond
//   et N dans campaign.json), sortie sous candidates/<répertoire>/<run> ou
//   results/interruptions/<configuration>/<run>, sur une branche neuve
//   poussée avec sa PR en brouillon avant l'agent (B2) ;
// - contrôle : `agent-run --control <configuration> <kit>`, jamais compté,
//   plafond de sécurité de 4 h, sortie sous fixtures/control-runs/, commitée
//   sur la branche courante, sans branche ni PR.
//
// Le journal va dans un fichier hors du dépôt, jamais à l'écran : la commande
// n'affiche qu'une ligne de progression. Les signaux (SIGINT, SIGTERM,
// SIGHUP) arrêtent la préparation sans relevé, font de l'agent en cours une
// interruption, et sont différés après la fin de l'agent (D1, D2).
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ISOLATION_SCRIPT } from "../../scripts/trial-agent.ts";
import { CONTAINER_HOME, redactLog, type Replacement, sessionIdsOf } from "../../scripts/redact-log.ts";
import { copyDigest } from "../../scripts/legacy-copy.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import {
  AGENT_RUN_FILE,
  AGENT_RUN_FORMAT,
  type ConfigurationFile,
  INTERRUPTION_FILE,
  INTERRUPTION_FORMAT,
  INTERRUPTIONS,
  type Kit,
  MEASURED_FOLDER,
} from "../../score/configuration.ts";
import type { AgentAdapter } from "../agents/adapter.ts";
import { ADAPTERS } from "../agents/claude-code.ts";
import type { AgentFacts, Host, RunState } from "./host.ts";
import { classify, type Outcome } from "./outcome.ts";
import { completeJournal, copyDelivery, type DeliveryReport, type Secret } from "./output.ts";
import { CAMPAIGN_ACCOUNT_VARIABLE, DOCKERFILE_LABEL, inN, kitProblems, prerequisiteProblems, repositoryProblems, runNameProblem, sleptBetween, toolVersionProblem } from "./plan.ts";

export const CONFIGURATIONS = "results/configurations";
export const AS_IS_KIT = "prompts/as-is";
export const KIT_CAMPAIGN_FILE = "campaign.json";
export const CONTROL_RUNS = "fixtures/control-runs";
// Plafond de sécurité des runs de contrôle (spec, « Plafond de durée »).
export const CONTROL_CEILING_MS = 4 * 3_600_000;
// Dossier de livraison que nomme le brief (kit du candidat d'essai, repris
// par prompts/as-is/).
export const DELIVERY = "nouvelle-application";
// Limites du conteneur (D5) : trois quarts de la mémoire de la machine
// virtuelle de Docker, et un nombre de processus large pour npm et un build.
const MEMORY_SHARE = 0.75;
export const PIDS_LIMIT = 4096;
const LOCK_CHECK_MS = 30_000;
const PROGRESS_MS = 60_000;
const AGENT_WORKDIR = "/work";

// Plafond et N, écrits dans le kit avant le premier run compté (S5, #237).
export interface KitCampaign {
  format: "kit-campaign/1";
  ceilingMs: number;
  n: number;
}

export type AgentRunRequest = { mode: "counted"; configuration: string; run: string } | { mode: "control"; configuration: string; kit: string };

export type AgentRunResult =
  | { status: "refused"; problems: string[] }
  // Un signal avant le lancement de l'agent : rien n'a commencé, rien n'est noté.
  | { status: "aborted"; signal: string }
  | { status: "done"; outcome: Outcome; runDir?: string; recordDir?: string; commit: string };

class Aborted extends Error {
  readonly signal: string;
  constructor(signal: string) {
    super(`Interrupted by ${signal} before the agent started: nothing was launched, nothing is recorded`);
    this.signal = signal;
  }
}

const refused = (problems: string[]): AgentRunResult => ({ status: "refused", problems });

function readJson<T>(host: Host, path: string): T {
  return JSON.parse(readFileSync(join(host.root, path), "utf8")) as T;
}

function folders(host: Host, path: string): string[] {
  const full = join(host.root, path);
  return existsSync(full) ? readdirSync(full, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name) : [];
}

function fileDigest(host: Host, path: string): string {
  return cited(sha256(readFileSync(join(host.root, path))));
}

// Empreintes du kit et de la copie que recevra l'agent.
function actualKit(host: Host, kitDir: string): Kit {
  return { prompt: fileDigest(host, `${kitDir}/prompt.md`), brief: fileDigest(host, `${kitDir}/brief.md`), copyDigest: `sha256:${copyDigest(host.legacyCopy())}` };
}

export async function agentRun(host: Host, request: AgentRunRequest): Promise<AgentRunResult> {
  // Étape 0 : la configuration, l'adaptateur, les prérequis ; rien ne touche
  // encore à la pile.
  const configurationPath = request.mode === "counted" ? `${CONFIGURATIONS}/${request.configuration}.json` : request.configuration;
  if (!existsSync(join(host.root, configurationPath))) return refused([`No configuration ${configurationPath}`]);
  const configuration = readJson<ConfigurationFile>(host, configurationPath);
  const adapter = ADAPTERS.get(configuration.tool);
  if (adapter === undefined) return refused([`No adapter for tool ${configuration.tool}`]);
  const leftover = host.state.read();
  if (leftover !== undefined) return refused([`Run ${leftover.run} of ${leftover.configuration}, launched ${leftover.startedAt}, has no record: npm run migrabench -- agent-run --recover`]);
  const dockerfileDigest = fileDigest(host, `${adapter.dockerfileDir}/Dockerfile`);
  const prerequisites = prerequisiteProblems(adapter, configuration, { env: host.env, image: await host.docker.image(adapter.image), dockerfileDigest });
  if (prerequisites.length > 0) return refused(prerequisites);

  // Étape 1 : l'arbre, le commit, le kit, le nom du run, N, la version.
  const counted = request.mode === "counted";
  const head = host.repo.head();
  const repository = repositoryProblems({ counted, dirty: host.repo.dirty(), head, originMain: counted ? host.repo.originMain() : head });
  if (repository.length > 0) return refused(repository);
  const kitDir = request.mode === "counted" ? AS_IS_KIT : request.kit;
  const kit = actualKit(host, kitDir);
  const kitIssues = kitProblems(configuration.kit, kit);
  if (kitIssues.length > 0) return refused(kitIssues);
  let ceilingMs = CONTROL_CEILING_MS;
  let run: string;
  if (request.mode === "counted") {
    if (configuration.id !== request.configuration) return refused([`${configurationPath} declares id ${configuration.id}`]);
    const campaign = readJson<KitCampaign>(host, `${AS_IS_KIT}/${KIT_CAMPAIGN_FILE}`);
    if (campaign.format !== "kit-campaign/1" || !(campaign.ceilingMs > 0) || !(campaign.n > 0)) return refused([`${AS_IS_KIT}/${KIT_CAMPAIGN_FILE} gives no ceiling and no N`]);
    ceilingMs = campaign.ceilingMs;
    const used = host.repo.usedRunNames(configuration.id);
    const closed = used.closedUnmerged.map((name) => `The pull request of ${name} was closed without merge: version its outcome before any other run`);
    if (closed.length > 0) return refused(closed);
    const names = [...used.names, ...folders(host, configuration.directory), ...folders(host, `${INTERRUPTIONS}${configuration.id}`)];
    const nameIssue = runNameProblem(request.run, names);
    if (nameIssue !== undefined) return refused([nameIssue]);
    const interruptions = configuration.interruptions.filter((path) => readJson<{ cause: string }>(host, `${path}/${INTERRUPTION_FILE}`).cause === "interrupted");
    const already = inN({ runs: configuration.runs.length, interruptions, open: used.open });
    if (already >= campaign.n) return refused([`Configuration ${configuration.id} has ${already} runs in N already, N is ${campaign.n}`]);
    run = request.run;
  } else {
    run = host.now().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  }
  const toolVersion = await host.docker.version(adapter.image, adapter.versionCommand);
  const versionIssue = toolVersionProblem(toolVersion, previousVersions(host, configuration));
  if (versionIssue !== undefined) return refused([versionIssue]);

  const base = counted ? undefined : `${CONTROL_RUNS}/${configuration.id}`;
  const runDir = base === undefined ? `${configuration.directory}/${run}` : `${base}/${run}`;
  const recordDir = base === undefined ? `${INTERRUPTIONS}${configuration.id}/${run}` : `${base}/interruptions/${run}`;

  // Étape 2 : verrou du banc, arrêt de la pile.
  const lock = host.lock.acquire();
  if (!lock.ok) return refused([`The bench lock is held: ${lock.message}`]);
  let phase: "prepare" | "agent" | "finishing" = "prepare";
  let pending: NodeJS.Signals | undefined;
  const agentAbort = new AbortController();
  let interruption: NodeJS.Signals | undefined;
  const stopListening = host.signals.listen((signal) => {
    if (phase === "prepare") pending ??= signal;
    else if (phase === "agent") {
      interruption ??= signal;
      agentAbort.abort();
    } else host.print(`agent-run: ${signal} received after the end of the agent, the run is finished first`);
  });
  const checkpoint = () => {
    if (pending !== undefined) throw new Aborted(pending);
  };
  const container = `agent-run-${configuration.id}-${run}`.toLowerCase();
  let containerStarted = false;
  try {
    await host.stack.stop();
    checkpoint();
    const running = await host.docker.benchContainers();
    if (running.length > 0) return refused([`Bench containers still run, stop them first:\n${running.join("\n")}`]);

    // Étape 3 : copie expurgée dans un dossier neuf, hors du dépôt et de $HOME.
    const workDir = realpathSync(host.temp("agent-run-work-"));
    const journalDir = realpathSync(host.temp("agent-run-journal-"));
    const copy = host.legacyCopy();
    for (const file of copy) {
      mkdirSync(dirname(join(workDir, "legacy-app", file.path)), { recursive: true });
      writeFileSync(join(workDir, "legacy-app", file.path), file.content);
    }
    writeFileSync(join(workDir, "brief.md"), readFileSync(join(host.root, kitDir, "brief.md")));
    const prompt = readFileSync(join(host.root, kitDir, "prompt.md"), "utf8");
    checkpoint();

    // Étape 4 : sonde d'isolement à chaque run.
    const memoryBytes = Math.floor((await host.docker.memTotal()) * MEMORY_SHARE);
    const credentials = adapter.credentials(configuration.access.mode);
    const containerArgs = (name: string, extra: string[]) => ["run", "--name", name, "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", String(memoryBytes), "--pids-limit", String(PIDS_LIMIT), "--mount", `type=bind,source=${workDir},target=${AGENT_WORKDIR}`, ...extra];
    const isolation = await host.docker.probe([...containerArgs(`${container}-isolation`, ["--rm"]), adapter.image, "sh", "-c", ISOLATION_SCRIPT, "isolation", host.root, host.machine.home, host.machine.user]);
    const isolationPath = join(journalDir, "isolation.txt");
    writeFileSync(isolationPath, isolation.output);
    if (isolation.code !== 0) return refused([`The isolation probe failed, nothing was launched:\n${isolation.output}`]);
    checkpoint();
    if (counted) host.repo.startBranch(`agent-run/${configuration.id}/${run}`, `Run ${run} of ${configuration.id}`);

    // Étape 5 : l'agent, sous le plafond, journal dans un fichier.
    const journalPath = join(journalDir, adapter.journalName);
    const stderrPath = join(journalDir, "stderr.txt");
    const loadStart = host.machine.load();
    const startedAt = host.now();
    const state: RunState = {
      configuration: configuration.id,
      configurationPath,
      run,
      mode: request.mode,
      phase: "agent",
      container,
      workDir,
      journalPath,
      stderrPath,
      isolationPath,
      startedAt: startedAt.toISOString(),
      runDir,
      recordDir,
      kit,
      toolVersion,
      benchCommit: head,
      image: adapter.image,
      dockerfileDigest,
      ceilingMs,
      memoryBytes,
      pidsLimit: PIDS_LIMIT,
      loadStart,
    };
    host.state.write(state);
    phase = "agent";
    if (pending !== undefined) {
      interruption = pending;
      agentAbort.abort();
    }
    let benchFailure: AgentFacts["benchFailure"];
    const lockLost = () => {
      if (benchFailure === undefined && !lock.held()) {
        benchFailure = { reason: "bench-lock-lost", detail: "agent-run no longer holds the bench lock: another tool of the bench may have started the stack, the isolation of the agent is not guaranteed" };
        agentAbort.abort();
      }
    };
    const lockTimer = setInterval(lockLost, host.lockCheckMs ?? LOCK_CHECK_MS);
    const progress = setInterval(() => host.print(`agent-run: ${configuration.id} ${run}, ${elapsed(host.now().getTime() - startedAt.getTime())} elapsed`), PROGRESS_MS);
    const awake = host.machine.keepAwake();
    host.print(`agent-run: ${configuration.id} ${run} started, journal in ${journalPath}`);
    containerStarted = true;
    let exit;
    try {
      exit = await host.docker.runAgent({ args: [...containerArgs(container, credentials.passed.flatMap((name) => ["-e", name])), adapter.image, ...adapter.command(prompt, configuration)], container, workDir, journalPath, stderrPath, ceilingMs, abort: agentAbort.signal });
    } finally {
      clearInterval(lockTimer);
      clearInterval(progress);
      awake();
    }
    lockLost();
    const endedAt = host.now();
    phase = "finishing";
    const facts: AgentFacts = {
      exit,
      endedAt: endedAt.toISOString(),
      slept: sleptBetween(host.machine.pmsetLog(), startedAt, endedAt),
      ...(interruption === undefined ? {} : { interruption }),
      ...(benchFailure !== undefined ? { benchFailure } : exit.dockerFailure === undefined ? {} : { benchFailure: { reason: "docker-unresponsive" as const, detail: exit.dockerFailure } }),
      loadEnd: host.machine.load(),
    };
    const finishing: RunState = { ...state, phase: "finishing", agent: facts };
    host.state.write(finishing);
    await host.docker.remove(container);
    containerStarted = false;
    return finish(host, adapter, configuration, finishing);
  } catch (error) {
    if (error instanceof Aborted) return { status: "aborted", signal: error.signal };
    throw error;
  } finally {
    stopListening();
    if (containerStarted) await host.docker.remove(container);
    await host.stack.up();
    lock.release();
  }
}

// D3 : un lancement tué sans relevé (SIGKILL, panne de la machine). Pendant
// l'agent, il devient une interruption, signal inconnu, à la dernière
// écriture de son journal ; après la fin de l'agent, le run est fini.
export async function recoverRun(host: Host): Promise<AgentRunResult> {
  const state = host.state.read();
  if (state === undefined) return refused(["No launch to recover"]);
  const configuration = readJson<ConfigurationFile>(host, state.configurationPath);
  const adapter = ADAPTERS.get(configuration.tool);
  if (adapter === undefined) return refused([`No adapter for tool ${configuration.tool}`]);
  const lock = host.lock.acquire();
  if (!lock.ok) return refused([`The bench lock is held: ${lock.message}`]);
  try {
    await host.docker.remove(state.container);
    if (state.phase === "finishing" && state.agent !== undefined) return finish(host, adapter, configuration, state);
    const journalWritten = existsSync(state.journalPath) ? statSync(state.journalPath).mtime : new Date(state.startedAt);
    const agent: AgentFacts = { exit: { exitCode: -1, stoppedAtCeiling: false, oomKilled: false }, endedAt: journalWritten.toISOString(), slept: false, interruption: "unknown", loadEnd: host.machine.load() };
    return finish(host, adapter, configuration, { ...state, phase: "finishing", agent });
  } finally {
    await host.stack.up();
    lock.release();
  }
}

// Étapes 6 à 9 : contrôle du journal, expurgation, provenance, commit.
function finish(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile, state: RunState): AgentRunResult {
  const agent = state.agent as AgentFacts;
  const raw = existsSync(state.journalPath) ? readFileSync(state.journalPath, "utf8") : "";
  const { text: journal, droppedLastLine } = completeJournal(raw);
  const outcome = classify(adapter, configuration, { journal, exitCode: agent.exit.exitCode, stoppedAtCeiling: agent.exit.stoppedAtCeiling, oomKilled: agent.exit.oomKilled, slept: agent.slept, ...(agent.interruption === undefined ? {} : { interruption: agent.interruption }), ...(agent.benchFailure === undefined ? {} : { benchFailure: agent.benchFailure }) });

  const secrets = secretsOf(host, adapter, configuration);
  const replacements = journalReplacements(host, secrets, state.workDir, journal);
  const redacted = redactLog(journal, replacements);
  const isolation = state.isolationPath !== undefined && existsSync(state.isolationPath) ? redactLog(readFileSync(state.isolationPath, "utf8"), replacements).text : undefined;
  const stderr = state.stderrPath !== undefined && existsSync(state.stderrPath) ? redactLog(readFileSync(state.stderrPath, "utf8"), replacements).text : "";
  const common = {
    configuration: configuration.id,
    run: state.run,
    kit: state.kit,
    startedAt: state.startedAt,
  };
  const facts = {
    mode: state.mode,
    benchCommit: state.benchCommit,
    tool: configuration.tool,
    toolVersion: state.toolVersion,
    image: { name: state.image, ...(state.dockerfileDigest === undefined ? {} : { dockerfileDigest: state.dockerfileDigest }) },
    model: configuration.model,
    effort: configuration.effort,
    access: configuration.access,
    ceilingMs: state.ceilingMs,
    durationMs: Date.parse(agent.endedAt) - Date.parse(state.startedAt),
    exitCode: agent.exit.exitCode,
    oomKilled: agent.exit.oomKilled,
    container: { memoryBytes: state.memoryBytes, pidsLimit: state.pidsLimit },
    machineLoad: { start: state.loadStart, end: agent.loadEnd },
  };
  const journalFile = { file: adapter.journalName, digest: cited(sha256(redacted.text)), droppedLastLine, redactions: redacted.counts };
  const written: Record<string, string> = {};
  let listed: { list: "runs" | "substituted" | "interruptions"; path: string };
  let delivery: DeliveryReport | undefined;
  if (outcome.kind === "run" || outcome.kind === "substituted") {
    delivery = copyDelivery({ work: state.workDir, delivery: DELIVERY, dest: join(host.root, state.runDir, MEASURED_FOLDER), secrets });
    const record = {
      format: AGENT_RUN_FORMAT,
      ...common,
      endedAt: agent.endedAt,
      stoppedAtCeiling: agent.exit.stoppedAtCeiling,
      ...(outcome.kind === "run" && outcome.stoppedBy !== undefined ? { stoppedBy: outcome.stoppedBy } : {}),
      outcome,
      ...facts,
      journal: journalFile,
      delivery,
    };
    written[`${state.runDir}/${AGENT_RUN_FILE}`] = `${JSON.stringify(record, null, 2)}\n`;
    written[`${state.runDir}/provenance/${adapter.journalName}`] = redacted.text;
    if (isolation !== undefined) written[`${state.runDir}/provenance/isolation.txt`] = isolation;
    listed = { list: outcome.kind === "run" ? "runs" : "substituted", path: state.runDir };
  } else {
    const record = {
      format: INTERRUPTION_FORMAT,
      ...common,
      stoppedAt: agent.endedAt,
      cause: outcome.kind === "bench" ? "bench" : "interrupted",
      ...(outcome.kind === "interrupted" ? { signal: outcome.signal } : {}),
      ...(outcome.kind === "bench" ? { bench: { reason: outcome.reason, diagnostic: { file: "diagnostic.txt", digest: cited(sha256(diagnosticOf(outcome.detail, stderr))) } } } : {}),
      ...(redacted.text === "" ? {} : { journal: { file: adapter.journalName, digest: journalFile.digest } }),
      droppedLastLine,
      journalRedactions: redacted.counts,
      ...facts,
    };
    written[`${state.recordDir}/${INTERRUPTION_FILE}`] = `${JSON.stringify(record, null, 2)}\n`;
    if (redacted.text !== "") written[`${state.recordDir}/${adapter.journalName}`] = redacted.text;
    if (outcome.kind === "bench") written[`${state.recordDir}/diagnostic.txt`] = diagnosticOf(outcome.detail, stderr);
    if (isolation !== undefined) written[`${state.recordDir}/isolation.txt`] = isolation;
    listed = { list: "interruptions", path: state.recordDir };
  }
  // Aucun secret ni l'adresse du compte dans ce qui va être versionné.
  for (const [path, content] of Object.entries(written)) {
    for (const { label, value } of secrets) if (value !== "" && content.includes(value)) throw new Error(`${label} is still in ${path}: nothing is committed`);
    mkdirSync(dirname(join(host.root, path)), { recursive: true });
    writeFileSync(join(host.root, path), content);
  }
  const paths = [listed.path];
  if (state.mode === "counted") {
    // B4 : agent-run liste le run dans la configuration, dans le même commit.
    const file = readJson<ConfigurationFile>(host, state.configurationPath);
    file[listed.list] = [...file[listed.list], listed.path];
    writeFileSync(join(host.root, state.configurationPath), `${JSON.stringify(file, null, 2)}\n`);
    paths.push(state.configurationPath);
  }
  const message = outcome.kind === "run" || outcome.kind === "substituted" ? `${state.mode === "counted" ? "feat(candidates)" : "test(control-runs)"}: raw output of ${configuration.id} ${state.run} (${outcome.kind})` : `${state.mode === "counted" ? "chore(interruptions)" : "test(control-runs)"}: ${configuration.id} ${state.run} ${outcome.kind === "bench" ? `bench failure ${outcome.reason}` : `interrupted by ${outcome.signal}`}`;
  const commit = host.repo.commit(paths, message);
  if (state.mode === "counted") host.repo.push();
  host.state.clear();
  host.print(`agent-run: ${configuration.id} ${state.run}: ${outcome.kind}, committed ${commit}`);
  return { status: "done", outcome, ...(listed.list === "interruptions" ? { recordDir: state.recordDir } : { runDir: state.runDir }), commit };
}

function diagnosticOf(detail: string, stderr: string): string {
  return `${detail}\n${stderr === "" ? "" : `\nstderr of the agent container:\n${stderr}`}`;
}

// Secrets passés au conteneur, et adresse du compte de campagne (étape 7).
function secretsOf(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): Secret[] {
  const labels: Readonly<Record<string, string>> = { CLAUDE_CODE_OAUTH_TOKEN: "<OAUTH_TOKEN>", ANTHROPIC_API_KEY: "<API_KEY>" };
  const secrets = adapter.credentials(configuration.access.mode).passed.map((name) => ({ label: labels[name] ?? `<${name}>`, value: host.env[name] ?? "" }));
  const account = host.env[CAMPAIGN_ACCOUNT_VARIABLE] ?? "";
  return [...secrets, ...(account === "" ? [] : [{ label: "<CAMPAIGN_ACCOUNT>", value: account }])].filter(({ value }) => value !== "");
}

function journalReplacements(host: Host, secrets: readonly Secret[], workDir: string, journal: string): Replacement[] {
  const workDirs = [...new Set([resolve(workDir), existsSync(workDir) ? realpathSync(workDir) : workDir])];
  return [
    ...secrets,
    { label: "<HOME>", value: host.machine.home },
    { label: "<USER>", value: host.machine.user },
    { label: "<HOST>", value: host.machine.host },
    ...workDirs.map((value) => ({ label: "<WORKDIR>", value })),
    ...sessionIdsOf(journal).map((value) => ({ label: "<SESSION_ID>", value })),
    { label: "<CONTAINER_HOME>", value: CONTAINER_HOME },
  ];
}

// Versions de l'outil des runs et relevés déjà versionnés (A3).
function previousVersions(host: Host, configuration: ConfigurationFile): string[] {
  const records = [...configuration.runs, ...configuration.substituted].map((run) => `${run}/${AGENT_RUN_FILE}`).concat(configuration.interruptions.map((path) => `${path}/${INTERRUPTION_FILE}`));
  return records.flatMap((path) => {
    if (!existsSync(join(host.root, path))) return [];
    const version = readJson<{ toolVersion?: unknown }>(host, path).toolVersion;
    return typeof version === "string" ? [version] : [];
  });
}

function elapsed(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// Image de l'adaptateur, avec l'empreinte de son Dockerfile en label (A3).
export async function buildImage(host: Host, tool: string): Promise<void> {
  const adapter = ADAPTERS.get(tool);
  if (adapter === undefined) throw new Error(`No adapter for tool ${tool}`);
  await host.docker.build(adapter.image, adapter.dockerfileDir, { [DOCKERFILE_LABEL]: fileDigest(host, `${adapter.dockerfileDir}/Dockerfile`) });
}
