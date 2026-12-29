// `node scripts/probe-skill-loading.ts [--check] <outil>` : la sonde du
// chargement des skills en mode `-p` (#324), selon le protocole figé
// fixtures/agent-probes/skill-loading/protocole.md. Lancée par Karim, jamais
// par la CI ni par une session d'agent : elle consomme le compte de campagne
// ou le quota d'AI Studio. `--check` contrôle les conditions et ne lance rien.
//
// Un essai avec le skill factice, puis un témoin sans lui, avec la commande, le
// réseau et les variables de l'adaptateur. Les conditions attendues sont lues
// dans les relevés des cinq runs sans cadrage de l'outil. Aucune image n'est
// construite. Un seul essai par outil : le dossier de sortie, créé juste avant
// le premier conteneur de l'agent, fait refuser tout autre lancement.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import type { Host } from "../runner/agent-run/host.ts";
import { classify } from "../runner/agent-run/outcome.ts";
import { completeJournal } from "../runner/agent-run/output.ts";
import { campaignAccountSecrets } from "../shared/campaign-accounts.ts";
import { prerequisiteProblems, sleptBetween } from "../runner/agent-run/plan.ts";
import { realHost } from "../runner/agent-run/real-host.ts";
import { CONFIGURATIONS, GATEWAY_DIRECTORY, imageDigest } from "../runner/agent-run/run.ts";
import type { AgentAdapter, AgentNetwork } from "../runner/agents/adapter.ts";
import { GATEWAY_IMAGE } from "../runner/agents/gateway/gateway.ts";
import { ADAPTERS } from "../runner/agents/index.ts";
import { AGENT_RUN_FILE, type ConfigurationFile } from "../score/configuration.ts";
import { CONTAINER_PIDS_LIMIT, containerMemoryBytes } from "../score/kit-campaign.ts";
import { GATEWAY_FILE } from "../score/session-models.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { CONTAINER_HOME, redactLog, type Replacement, sessionIdsOf } from "./redact-log.ts";
import { type Launch, PROBE_DIRECTORY, type ProbedTool, readTrace, type Result, SKILL_NAME, skillValue, verdict } from "./skill-loading.ts";

const SKILL_PLACES: Readonly<Record<ProbedTool, string>> = { "claude-code": ".claude/skills", "antigravity-cli": ".agents/skills" };
// Les noms des lancements, du relevé et des résultats sont les libellés de
// protocole.md, figé avant les lancements : ils restent en français.
const RECORD_FILE = "releve.json";

export type ProbeResult = { status: "refused"; problems: string[] } | { status: "checked" } | { status: "done"; result: Result; out: string; commit: string };

export interface Conditions {
  image: { name: string; id: string; dockerfileDigest: string };
  toolVersion: string;
  memoryBytes: number;
  pidsLimit: number;
  vmMemoryBytes: number;
  desktop: string;
  ceilingMs: number;
  gatewayRules: unknown;
}

const readJson = <T>(host: Host, path: string): T => JSON.parse(readFileSync(join(host.root, path), "utf8")) as T;

// Les conditions d'un run, lues dans son relevé et dans la première ligne du
// journal de sa passerelle.
interface RunRecord {
  image: Conditions["image"];
  toolVersion: string;
  container: { memoryBytes: number; pidsLimit: number };
  docker: { vmMemoryBytes: number; desktop: string };
  ceilingMs: number;
}

function conditionsOf(host: Host, run: string): Conditions {
  const record = readJson<RunRecord>(host, `${run}/${AGENT_RUN_FILE}`);
  const [started = ""] = readFileSync(join(host.root, dirname(`${run}/${AGENT_RUN_FILE}`), GATEWAY_FILE), "utf8").split("\n");
  return {
    image: record.image,
    toolVersion: record.toolVersion,
    memoryBytes: record.container.memoryBytes,
    pidsLimit: record.container.pidsLimit,
    vmMemoryBytes: record.docker.vmMemoryBytes,
    desktop: record.docker.desktop,
    ceilingMs: record.ceilingMs,
    gatewayRules: JSON.parse(started).rules,
  };
}

const differences = (expected: Conditions, found: Conditions, where: string): string[] =>
  (Object.keys(expected) as (keyof Conditions)[]).flatMap((key) => (isDeepStrictEqual(expected[key], found[key]) ? [] : [`${key}: ${where} gives ${JSON.stringify(found[key])}, where the runs without framing have ${JSON.stringify(expected[key])}`]));

// Les conditions d'un lancement : les cinq runs sans cadrage s'accordent, et la
// machine les redonne. Partagé avec scripts/write-skills.ts (#313).
export async function runConditions(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): Promise<{ problems: string[]; conditions?: Conditions; network: AgentNetwork; gatewayImage: string }> {
  const network = adapter.network?.(configuration, "");
  if (network === undefined) throw new Error(`${adapter.name} gives no network`);

  const runs = configuration.runs.map((run) => conditionsOf(host, run));
  const [expected] = runs;
  if (expected === undefined || runs.length !== 5) return { problems: [`${configuration.id} has ${runs.length} runs, where five are expected`], network, gatewayImage: "" };
  const problems = runs.flatMap((run, index) => differences(expected, run, configuration.runs[index] as string));
  const image = await host.docker.image(adapter.image);
  problems.push(...prerequisiteProblems(adapter, configuration, { env: host.env, image, dockerfileDigest: imageDigest(host.root, adapter.dockerfileDir) }));
  const gateway = await host.docker.image(GATEWAY_IMAGE);
  if (gateway.dockerfileDigest !== imageDigest(host.root, GATEWAY_DIRECTORY)) problems.push(`Image ${GATEWAY_IMAGE} is not the one of ${GATEWAY_DIRECTORY}: stop here, nothing is rebuilt`);
  const vm = await host.docker.vm();
  const found: Conditions = {
    image: { name: adapter.image, id: image.id ?? "", dockerfileDigest: image.dockerfileDigest ?? "" },
    toolVersion: image.present ? await host.docker.version(adapter.image, adapter.versionCommand) : "",
    memoryBytes: containerMemoryBytes(vm.memoryBytes),
    pidsLimit: CONTAINER_PIDS_LIMIT,
    vmMemoryBytes: vm.memoryBytes,
    desktop: vm.desktop,
    ceilingMs: expected.ceilingMs,
    gatewayRules: network.rules,
  };
  problems.push(...differences(expected, found, "this machine"));
  const dirty = host.repo.dirty();
  if (dirty.length > 0) problems.push(`The tree is modified, commit first:\n${dirty.join("\n")}`);
  const running = await host.docker.benchContainers();
  if (running.length > 0) problems.push(`Bench containers still run, stop them first (docker compose stop): ${running.join(", ")}`);
  return { problems, conditions: expected, network, gatewayImage: gateway.id ?? "" };
}

export async function probeSkillLoading(host: Host, tool: ProbedTool, { checkOnly = false } = {}): Promise<ProbeResult> {
  const adapter = ADAPTERS.get(tool) as AgentAdapter;
  const configuration = readJson<ConfigurationFile>(host, `${CONFIGURATIONS}/${tool}-without-framing.json`);
  const out = `${PROBE_DIRECTORY}/${tool}`;
  if (existsSync(join(host.root, out))) return { status: "refused", problems: [`${out} exists: the protocol allows one attempt per tool`] };
  const { problems, conditions: expected, network, gatewayImage } = await runConditions(host, adapter, configuration);
  if (problems.length > 0 || expected === undefined) return { status: "refused", problems };
  if (checkOnly) return { status: "checked" };

  const benchCommit = host.repo.head();
  const lock = host.lock.acquire();
  if (!lock.ok) return { status: "refused", problems: [`The bench lock is held: ${lock.message}`] };
  const abort = new AbortController();
  let interruption: NodeJS.Signals | undefined;
  const stopListening = host.signals.listen((signal) => {
    interruption ??= signal;
    abort.abort();
  });
  const awake = host.machine.keepAwake();
  try {
    const skill = readFileSync(join(host.root, PROBE_DIRECTORY, "skill/SKILL.md"), "utf8");
    const prompt = readFileSync(join(host.root, PROBE_DIRECTORY, "prompt.md"), "utf8");
    const value = skillValue(skill);
    const launches: Partial<Record<"essai" | "temoin", Launch>> = {};
    for (const name of ["essai", "temoin"] as const) {
      if (interruption !== undefined) break;
      host.print(`probe-skill-loading: ${tool}, ${name}`);
      launches[name] = await launch(host, { adapter, configuration, network, conditions: expected, name, prompt, value, out, ...(name === "essai" ? { skill: { path: `${SKILL_PLACES[tool]}/${SKILL_NAME}/SKILL.md`, content: skill } } : {}), abort: abort.signal, interruption: () => interruption });
    }
    if (Object.keys(launches).length === 0) return { status: "refused", problems: [`Interrupted by ${interruption} before any launch`] };
    const result = verdict(launches.essai, launches.temoin);
    const digest = (text: string) => cited(sha256(text));
    const record = { tool, result, benchCommit, protocol: { file: "protocole.md", prompt: digest(prompt), skill: digest(skill), value }, ...expected, gatewayImage, launches };
    writeFileSync(join(host.root, out, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
    const commit = host.repo.commit([out], `test(agent-probes): raw output of the skill loading probe on ${tool} (#324)`);
    return { status: "done", result, out, commit };
  } finally {
    awake();
    stopListening();
    lock.release();
  }
}

// Les options de conteneur d'agent-run (runner/agent-run/run.ts).
export function containerArgs({ container, workDir, networkName, network, conditions }: { container: string; workDir: string; networkName: string; network: AgentNetwork; conditions: Conditions }): string[] {
  return ["run", "--name", container, "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", String(conditions.memoryBytes), "--pids-limit", String(conditions.pidsLimit), "--mount", `type=bind,source=${workDir},target=/work`, "--network", networkName, ...Object.entries(network.env).flatMap(([key, content]) => ["-e", `${key}=${content}`])];
}

interface LaunchInput {
  adapter: AgentAdapter;
  configuration: ConfigurationFile;
  network: AgentNetwork;
  conditions: Conditions;
  name: "essai" | "temoin";
  prompt: string;
  value: string;
  out: string;
  skill?: { path: string; content: string };
  abort: AbortSignal;
  interruption(): NodeJS.Signals | undefined;
}

// Un lancement de l'agent, dans un conteneur, un répertoire et une passerelle
// neufs. Ses sorties expurgées sont écrites aussitôt.
async function launch(host: Host, { adapter, configuration, network, conditions, name, prompt, value, out, skill, abort, interruption }: LaunchInput) {
  const workDir = realpathSync(host.temp("agent-run-work-"));
  const journalDir = realpathSync(host.temp("agent-run-journal-"));
  if (skill !== undefined) {
    mkdirSync(dirname(join(workDir, skill.path)), { recursive: true });
    writeFileSync(join(workDir, skill.path), skill.content);
  }
  const container = `skill-probe-${adapter.tool}-${name}`;
  const gateway = `${container}-gateway`;
  const networkName = `${container}-net`;
  const journalPath = join(journalDir, adapter.journalName);
  const stderrPath = join(journalDir, "stderr.txt");
  const args = [...containerArgs({ container, workDir, networkName, network, conditions }), conditions.image.id, ...adapter.command(prompt, configuration)];
  await host.docker.removeGateway(gateway, networkName);
  try {
    await host.docker.startGateway(gateway, networkName, network.rules);
    const dir = join(host.root, out, name);
    mkdirSync(dir, { recursive: true });
    const startedAt = host.now();
    writeFileSync(join(dir, "lancement.json"), `${JSON.stringify({ startedAt: startedAt.toISOString() })}\n`);
    const exit = await host.docker.runAgent({ args, container, workDir, journalPath, stderrPath, ceilingMs: conditions.ceilingMs, abort });
    const endedAt = host.now();
    const gatewayLog = await host.docker.gatewayLog(gateway);
    const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
    const { text: journal } = completeJournal(read(journalPath));
    const stderr = read(stderrPath);
    const signal = interruption();
    const outcome = classify(adapter, configuration, {
      journal,
      exitCode: exit.exitCode,
      stoppedAtCeiling: exit.stoppedAtCeiling,
      oomKilled: exit.oomKilled,
      slept: sleptBetween(host.machine.pmsetLog(), startedAt, endedAt),
      ...(signal === undefined ? {} : { interruption: signal }),
      ...(exit.dockerFailure === undefined ? {} : { benchFailure: { reason: "docker-unresponsive" as const, detail: exit.dockerFailure } }),
      ...(gatewayLog === undefined ? {} : { gateway: gatewayLog }),
      ...(adapter.toolLog === undefined ? {} : { toolLog: stderr }),
    });

    const secrets = secretsOf(host, adapter, configuration);
    const replacements = [...secrets, { label: "<HOME>", value: host.machine.home }, { label: "<USER>", value: host.machine.user }, { label: "<HOST>", value: host.machine.host }, { label: "<WORKDIR>", value: workDir }, ...sessionIdsOf(journal).map((id) => ({ label: "<SESSION_ID>", value: id })), { label: "<CONTAINER_HOME>", value: CONTAINER_HOME }];
    const files = { [adapter.journalName]: journal, [adapter.toolLog ?? "stderr.txt"]: stderr, [GATEWAY_FILE]: gatewayLog ?? "" };
    const redacted = Object.entries(files).map(([file, text]) => [file, redactLog(text, replacements).text] as const);
    for (const [file, text] of redacted) for (const secret of secrets) if (text.includes(secret.value)) throw new Error(`${secret.label} is still in ${file}: nothing is written`);
    for (const [file, text] of redacted) writeFileSync(join(dir, file), text);
    return {
      evaluable: outcome.kind === "run" && outcome.stoppedBy === undefined && exit.exitCode === 0 && !exit.stoppedAtCeiling,
      trace: readTrace(adapter.tool as ProbedTool, journal, value),
      outcome,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      exitCode: exit.exitCode,
      stoppedAtCeiling: exit.stoppedAtCeiling,
      digests: Object.fromEntries(redacted.map(([file, text]) => [file, cited(sha256(text))])),
    };
  } finally {
    await host.docker.remove(container);
    await host.docker.removeGateway(gateway, networkName);
  }
}

// Le secret de l'accès et les adresses des comptes, à ne jamais versionner.
export function secretsOf(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): Replacement[] {
  const passed = adapter.credentials(configuration.access.mode).passed.map((name) => ({ label: adapter.secretLabels[name] ?? `<${name}>`, value: host.env[name] ?? "" }));
  return [...passed, ...campaignAccountSecrets(host.env)].filter(({ value }) => value !== "");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = process.argv.slice(2);
  const tool = options.find((option) => !option.startsWith("--"));
  if (tool === undefined || !Object.hasOwn(SKILL_PLACES, tool)) {
    console.error(`Usage: node scripts/probe-skill-loading.ts [--check] <${Object.keys(SKILL_PLACES).join("|")}>`);
    process.exit(1);
  }
  const result = await probeSkillLoading(realHost(), tool as ProbedTool, { checkOnly: options.includes("--check") });
  if (result.status === "refused") console.error(`Refused, no agent was launched:\n${result.problems.join("\n")}`);
  else if (result.status === "checked") console.log(`${tool}: every condition holds, nothing was launched`);
  else console.log(`${tool}: ${result.result}; outputs in ${result.out}, committed ${result.commit}`);
  process.exitCode = result.status === "refused" ? 1 : 0;
}
