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
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ISOLATION_SCRIPT } from "../../scripts/trial-agent.ts";
import { CONTAINER_HOME, redactLog, type Replacement, sessionIdsOf } from "../../scripts/redact-log.ts";
import { copyDigest } from "../../scripts/legacy-copy.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import {
  AGENT_RUN_FILE,
  AGENT_RUN_FORMAT,
  type ConfigurationFile,
  type FramingFiles,
  type FramingKit,
  framingKitOf,
  INTERRUPTION_FILE,
  INTERRUPTION_FORMAT,
  INTERRUPTIONS,
  inRelaunchBudget,
  type Kit,
  MEASURED_FOLDER,
  type ModelServer,
} from "../../score/configuration.ts";
import { CONDITIONS_FILE, type ConditionsReading, PROBE_GATEWAY_FILE, servedConditions } from "../../score/conditions.ts";
import { ScoreError } from "../../score/input.ts";
import { GATEWAY_FILE, ROLLOUT_FILE, served } from "../../score/session-models.ts";
import { checkKitCampaign, CONTAINER_PIDS_LIMIT, containerMemoryBytes, dockerVmProblem, type DockerVm, type KitCampaign } from "../../score/kit-campaign.ts";
import type { AgentAdapter } from "../agents/adapter.ts";
import { ADAPTERS } from "../agents/index.ts";
import { GATEWAY_IMAGE, type GatewayRules } from "../agents/gateway/gateway.ts";
import { GATEWAY_ISOLATION_SCRIPT } from "./isolation.ts";
import { modelRequests, modelServerProblems, OLLAMA_URL_VARIABLE, serverFailure, serverUrlProblem } from "./model-server.ts";
import type { AgentFacts, Host, RunState } from "./host.ts";
import { classify, framedDeviation, type LaunchFacts, type Outcome } from "./outcome.ts";
import { completeJournal, copyDelivery, type Secret } from "./output.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack, type ProvidedStack } from "../provided-stack/description.ts";
import type { StackLaunch } from "../provided-stack/containers.ts";
import { curlScript, networkChecks } from "../provided-stack/network-probe.ts";
import { DATASET, NOTICE_FILE, NOTICE_TEMPLATE, renderNotice } from "../provided-stack/notice.ts";
import { leftovers, prepareLogDir, PROVIDED_IMAGES, removeStack, stackLost, startStack } from "../provided-stack/stack.ts";
import { buildContext, writeContext } from "../provided-stack/context.ts";
import { checkStack } from "./stack-checks.ts";
import { conditionsReading, type Expected, expectedOf, localCategory, minimalPrompt, type Probe, readLocalConditions } from "./conditions.ts";
import { checkConditionsProblem, type ControlConfiguration, depositSkills, DOCKER_VM_FILE, framingKitProblems, isFramed, kitCampaignPathOf, parseProvidedStackImages, PROVIDED_STACK_IMAGES_FILE, readDockerVmRecord, skillListing } from "./framing.ts";
import { blockingRefusals, refusalFolder } from "./refusals.ts";
import { campaignStopProblems, MEMORY_DECISIONS_FILE, MEMORY_DECISIONS_FORMAT, memoryEvents, parseVmMemory, VM_MEMORY_COMMAND } from "./memory-events.ts";
import { PROVIDED_STACK_LABEL } from "../provided-stack/containers.ts";
import { type Material, probeValues, readMeasureValues } from "./value-probe.ts";
import { campaignAccountSecrets } from "../../shared/campaign-accounts.ts";
import { DOCKERFILE_LABEL, inN, kitProblems, prerequisiteProblems, repositoryProblems, runNameProblem, serverVersionProblem, sleptBetween, toolVersionProblem } from "./plan.ts";

export const CONFIGURATIONS = "results/configurations";
export const AS_IS_KIT = "prompts/as-is";
export const CONTROL_RUNS = "fixtures/control-runs";
// Plafond de sécurité des runs de contrôle (spec, « Plafond de durée »).
export const CONTROL_CEILING_MS = 4 * 3_600_000;
// Dossier de livraison que nomme le brief (kit du candidat d'essai, repris
// par prompts/as-is/).
export const DELIVERY = "nouvelle-application";
const LOCK_CHECK_MS = 30_000;
const PROGRESS_MS = 60_000;
// Durée de vie du conteneur de la position de l'agent : la sonde réseau et la
// sonde des valeurs tiennent en quelques minutes ; tué avec le lancement, il
// se retire seul ensuite (`--rm`).
const STACK_PROBE_LIFETIME_S = 900;
const AGENT_WORKDIR = "/work";
// La passerelle du banc (#236) : le dossier de son image.
export const GATEWAY_DIRECTORY = "runner/agents/gateway";
// Nombre de contrôles manqués d'affilée avant de tenir le serveur de modèle
// pour muet (#236, C3).
const MODEL_SERVER_MISSES = 3;
const SERVER_LOG_FILE = "ollama.log";

export type AgentRunRequest = { mode: "counted"; configuration: string; run: string } | { mode: "control"; configuration: string; kit: string };

// Le prompt minimal du contrôle des conditions, versionné et figé à G2.
export const MINIMAL_PROMPT_FILE = "prompts/framing/minimal-prompt.md";
// Fichiers de la pile fournie à côté du journal (#311).
const STACK_REPORT_FILE = "provided-stack.txt";
const STACK_LOG_FOLDER = "provided-stack";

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

// La configuration lue et son adaptateur, ou le refus.
function loaded(host: Host, path: string): { configuration: ConfigurationFile; adapter: AgentAdapter } | AgentRunResult {
  if (!existsSync(join(host.root, path))) return refused([`No configuration ${path}`]);
  const configuration = readJson<ConfigurationFile>(host, path);
  const adapter = ADAPTERS.get(configuration.tool);
  return adapter === undefined ? refused([`No adapter for tool ${configuration.tool}`]) : { configuration, adapter };
}

function fileDigest(host: Host, path: string): string {
  return cited(sha256(readFileSync(join(host.root, path))));
}

// Empreinte du dossier d'une image : celle de son Dockerfile seul s'il est
// seul (#234), sinon celle de tous ses fichiers.
export function imageDigest(root: string, directory: string): string {
  const files = readdirSync(join(root, directory)).toSorted();
  if (files.length === 1) return cited(sha256(readFileSync(join(root, directory, "Dockerfile"))));
  return cited(sha256(files.map((name) => `${name}\n${cited(sha256(readFileSync(join(root, directory, name))))}\n`).join("")));
}

// Les prérequis d'un agent derrière la passerelle (#236) : son image, et pour
// un accès local le serveur de modèle, chargé puis contrôlé (C5, B4, mémoire).
async function networkPrerequisites(host: Host, configuration: ConfigurationFile): Promise<{ problems: string[]; modelServer?: ModelServer }> {
  const image = await host.docker.image(GATEWAY_IMAGE);
  const expected = imageDigest(host.root, GATEWAY_DIRECTORY);
  if (!image.present || image.dockerfileDigest !== expected) return { problems: [`Image ${GATEWAY_IMAGE} is not built from ${GATEWAY_DIRECTORY}: npm run migrabench -- agent-run --build ${configuration.tool}`] };
  if (configuration.access.mode !== "local") return { problems: [] };
  const declared = configuration.localModel;
  if (declared === undefined) return { problems: [`Configuration ${configuration.id} declares no local model`] };
  const urlIssue = serverUrlProblem(host.env[OLLAMA_URL_VARIABLE]);
  if (urlIssue !== undefined) return { problems: [urlIssue] };
  // La VM de Docker en veille ne prend pas sa mémoire à la machine : elle est
  // réveillée avant de mesurer (ADR 0014).
  try {
    await host.docker.wake();
  } catch (error) {
    return { problems: [`The Docker VM cannot be woken: ${(error as Error).message}`] };
  }
  try {
    await host.modelServer.load(configuration.model);
  } catch (error) {
    host.print(`agent-run: the model could not be loaded: ${(error as Error).message}`);
  }
  let facts;
  try {
    facts = await host.modelServer.facts();
  } catch (error) {
    await unloadModel(host, configuration.model);
    return { problems: [`The model server does not answer: ${(error as Error).message}`] };
  }
  const problems = modelServerProblems(configuration.model, declared, facts);
  if (problems.length > 0) {
    await unloadModel(host, configuration.model);
    return { problems };
  }
  return { problems, modelServer: { version: facts.version, digest: declared.digest, contextLength: declared.contextLength, memory: { availableAfterLoadBytes: facts.availableMemoryBytes } } };
}

// Le modèle ne reste pas en mémoire après un refus ou un run (ADR 0014). Un
// échec se dit, sans rien changer à l'issue.
async function unloadModel(host: Host, model: string): Promise<void> {
  try {
    await host.modelServer.unload(model);
  } catch (error) {
    host.print(`agent-run: the model ${model} could not be unloaded, stop it (ollama stop ${model}): ${(error as Error).message}`);
  }
}

// Empreintes du kit et de la copie que recevra l'agent.
function actualKit(host: Host, kitDir: string): Kit {
  return { prompt: fileDigest(host, `${kitDir}/prompt.md`), brief: fileDigest(host, `${kitDir}/brief.md`), copyDigest: `sha256:${copyDigest(host.legacyCopy())}` };
}

// Ce que demande le contrôle des conditions, lu avant toute action : pour un
// lancement cadré (#312), et pour le témoin de compte, sans cadrage (spec 07,
// modification du 29/12/2026).
interface ConditionsCheck {
  vm: ReturnType<typeof readDockerVmRecord> & object;
  expected: Expected;
  rules: GatewayRules;
}

// Ce qu'un lancement cadré ajoute.
interface FramingLaunch extends ConditionsCheck {
  kit: FramingKit;
  files: FramingFiles;
  skillsDirectory: string;
  // Le dossier de l'outil à la racine de /work (`.claude`, `.agents`).
  skillsRoot: string;
  stack: ProvidedStack;
  images: StackLaunch["images"];
}

function conditionsCheck(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): ConditionsCheck | { problems: string[] } {
  const vm = readDockerVmRecord(host.root);
  if (vm === undefined) return { problems: [`No ${DOCKER_VM_FILE}: npm run migrabench -- agent-run --record-docker-vm, then commit it by a pull request`] };
  if (adapter.network === undefined) return { problems: [`${adapter.name} has no check of the conditions: it needs the gateway of the bench`] };
  return { vm, expected: expectedOf(host.root, adapter, vm.ncpu), rules: adapter.network(configuration, host.modelServer.upstream()).rules };
}

// Le contrôle seul, sans le cadrage. Les mêmes refus bloquent.
function prepareCheck(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): ConditionsCheck | { problems: string[] } {
  const blocking = blockingRefusals(host);
  if (blocking.length > 0) return { problems: blocking };
  try {
    return conditionsCheck(host, adapter, configuration);
  } catch (error) {
    return { problems: [`The check of the conditions cannot be prepared: ${(error as Error).message}`] };
  }
}

// Les refus qui ne lisent aucune condition : ils ne ferment pas la
// réutilisation des runs sans cadrage (cas 10).
function prepareFraming(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): FramingLaunch | { problems: string[] } {
  const { skillsDirectory, network } = adapter;
  if (skillsDirectory === undefined || network === undefined) return { problems: [`${adapter.name} has no framed launch: it needs a skills folder and the gateway of the bench`] };
  const blocking = blockingRefusals(host);
  if (blocking.length > 0) return { problems: blocking };
  try {
    const files = host.repo.framingFiles();
    const kit = framingKitOf(files);
    const differing = framingKitProblems(configuration.framingKit, kit);
    if (differing.length > 0) return { problems: differing };
    if (!existsSync(join(host.root, PROVIDED_STACK_IMAGES_FILE))) return { problems: [`No ${PROVIDED_STACK_IMAGES_FILE}: npm run migrabench -- agent-run --build-provided-stack`] };
    const check = conditionsCheck(host, adapter, configuration);
    if ("problems" in check) return check;
    return {
      ...check,
      kit,
      files,
      skillsDirectory,
      skillsRoot: skillsDirectory.split("/")[0] as string,
      stack: parseProvidedStack(readFileSync(join(host.root, PROVIDED_STACK_FILE), "utf8")),
      images: parseProvidedStackImages(readFileSync(join(host.root, PROVIDED_STACK_IMAGES_FILE), "utf8")),
    };
  } catch (error) {
    return { problems: [`The framed launch cannot be prepared: ${(error as Error).message}`] };
  }
}

// Expurgation des journaux d'avant l'agent, comme celle de sa provenance.
function redaction(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): (text: string) => string {
  const replacements = journalReplacements(host, secretsOf(host, adapter, configuration), host.root, "");
  return (text) => redactLog(text, replacements).text;
}

const readingText = (reading: ConditionsReading, redact: (text: string) => string) => redact(`${JSON.stringify(reading, null, 2)}\n`);

// Un relevé refusé : gardé hors du dépôt, puis versionné sur sa branche, dont
// agent-run ouvre la PR (cas 8). Aucun run ni relance n'est consommé.
function refuseConditions(host: Host, reading: ConditionsReading, { control, redact, secrets, probe }: { control: boolean; redact: (text: string) => string; secrets: readonly Secret[]; probe?: Probe }): AgentRunResult {
  const stamp = compactStamp(host.now());
  const folder = refusalFolder(reading.configuration, control, stamp);
  const contents = { [CONDITIONS_FILE]: readingText(reading, redact), ...(probe === undefined ? {} : { [PROBE_GATEWAY_FILE]: probe.log }) };
  for (const { label, value } of secrets) if (Object.values(contents).some((content) => content.includes(value))) throw new Error(`${label} is still in the reading of conditions: nothing is written`);
  const kept = host.temp("agent-run-refusal-");
  for (const [name, content] of Object.entries(contents)) writeFileSync(join(kept, name), content);
  // Hors du niveau de service, une valeur trouvée et différente ; sinon, ce
  // qui n'a pas pu être vérifié, avec le dernier essai.
  const differing = reading.conditions.filter(({ name, expected, found }) => (found === undefined ? !(control && name === "ceilingMs") : JSON.stringify(found) !== JSON.stringify(expected)));
  const lines = differing.map(({ name, expected, found, attempts }) => redact(`${name}: ${found === undefined ? `not verified (${attempts.at(-1)?.result ?? "no attempt"})` : `found ${JSON.stringify(found)}`}, expected ${JSON.stringify(expected)}`));
  const refusedByGateway = probe?.attempts.at(-1)?.result;
  if (lines.length === 0 && refusedByGateway !== undefined) lines.push(refusedByGateway);
  const what = reading.outcome === "deviation" ? "a deviation: every framed launch is refused from now on, the reuse of the runs without framing is closed for the campaign" : "unverified: launch again once its cause is lifted and its pull request merged";
  const summary = `The conditions of ${reading.configuration} ${reading.launch} are ${what}`;
  const branch = `conditions/${reading.configuration}-${stamp}`;
  const problems = [`${summary}\n${lines.join("\n")}`];
  try {
    host.repo.publishRefusal({ branch, title: `reading of ${reading.configuration} refused, ${reading.outcome}`, body: `${summary}.\n\n${lines.map((line) => `- ${line}`).join("\n")}\n\nWritten by \`migrabench agent-run\` (spec 07, #312). No framed launch goes until this pull request is merged.`, files: Object.fromEntries(Object.entries(contents).map(([name, content]) => [`${folder}/${name}`, content])) });
    problems.push(`Its reading is on branch ${branch}, whose pull request is open: merge it before any framed launch`);
  } catch (error) {
    problems.push(`Its reading is not published (${(error as Error).message}): it is kept in ${kept} and must go to ${folder}/ by a pull request from branch ${branch} before any framed launch`);
  }
  return refused(problems);
}

// Les niveaux de service servis pendant le run (cas 6) : relevés, sans suite.
function tiersOf(gateway: string | undefined): string[] | undefined {
  try {
    return servedConditions(gateway ?? "").serviceTiers as string[] | undefined;
  } catch (error) {
    if (error instanceof ScoreError) return undefined;
    throw error;
  }
}

const compactStamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

export async function agentRun(host: Host, request: AgentRunRequest): Promise<AgentRunResult> {
  // Étape 0 : la configuration, l'adaptateur, les prérequis ; rien ne touche
  // encore à la pile.
  const configurationPath = request.mode === "counted" ? `${CONFIGURATIONS}/${request.configuration}.json` : request.configuration;
  const found = loaded(host, configurationPath);
  if ("status" in found) return found;
  const { configuration, adapter } = found;
  // Comme le score (score/configuration.ts) : sans ce refus, un `framing` mal
  // écrit lancerait sans cadrage une configuration cadrée (relecture de #337).
  if (!isFramed(configuration) && configuration.framingKit !== undefined) return refused([`Configuration ${configuration.id} is without framing and declares a framing kit`]);
  const fieldIssue = checkConditionsProblem(configuration, request.mode === "control");
  if (fieldIssue !== undefined) return refused([fieldIssue]);
  const leftover = host.state.read();
  if (leftover !== undefined) return refused([`Run ${leftover.run} of ${leftover.configuration}, launched ${leftover.startedAt}, has no record: npm run migrabench -- agent-run --recover`]);
  // #330 : un OOM, ou une mémoire non mesurée, pendant un run cadré arrête la
  // campagne, tout lancement compris, jusqu'à la décision de Karim.
  const stop = campaignStop(host);
  if (stop.length > 0) return refused(stop);
  // #312 : un lancement cadré, contrôles compris, porte le kit de cadrage et
  // la pile fournie, et passe par le contrôle des conditions.
  const framed = isFramed(configuration);
  // Le témoin de compte passe par le même contrôle, sans rien du cadrage.
  const checked = framed || (configuration as ControlConfiguration).checkConditions === true;
  const dockerfileDigest = imageDigest(host.root, adapter.dockerfileDir);
  // L'image d'un lancement contrôlé est une condition : une autre image est un
  // écart versionné, jamais un simple refus.
  let image = checked ? { present: true, dockerfileDigest } : await host.docker.image(adapter.image);
  const prerequisites = prerequisiteProblems(adapter, configuration, { env: host.env, image, dockerfileDigest });
  if (prerequisites.length > 0) return refused(prerequisites);
  // Étape 1 : l'arbre, le commit, le kit, le nom du run, N, la version.
  const counted = request.mode === "counted";
  if (counted && configuration.offCampaign === true) return refused([`Configuration ${configuration.id} is off campaign: it runs as a control run only (--control)`]);
  const head = host.repo.head();
  const repository = repositoryProblems({ counted, dirty: host.repo.dirty(), head, originMain: counted ? host.repo.originMain() : head });
  if (repository.length > 0) return refused(repository);
  const kitDir = request.mode === "counted" ? AS_IS_KIT : request.kit;
  let framing: FramingLaunch | undefined;
  let check: ConditionsCheck | undefined;
  if (checked && resolve(host.root, kitDir) !== join(host.root, AS_IS_KIT)) return refused([`${framed ? "A framed launch" : "A launch whose conditions are checked"} takes the kit ${AS_IS_KIT}, where ${kitDir} is given`]);
  if (framed) {
    const prepared = prepareFraming(host, adapter, configuration);
    if ("problems" in prepared) return refused(prepared.problems);
    framing = prepared;
    check = prepared;
  } else if (checked) {
    const prepared = prepareCheck(host, adapter, configuration);
    if ("problems" in prepared) return refused(prepared.problems);
    check = prepared;
  }
  const kit = actualKit(host, kitDir);
  const kitIssues = checked ? [] : kitProblems(configuration.kit, kit);
  if (kitIssues.length > 0) return refused(kitIssues);
  let ceilingMs = CONTROL_CEILING_MS;
  let run: string;
  let vm: DockerVm | undefined;
  if (!checked) {
    try {
      vm = await host.docker.vm();
    } catch (error) {
      return refused([`Docker gives no VM: ${(error as Error).message}`]);
    }
  }
  if (request.mode === "counted") {
    if (configuration.id !== request.configuration) return refused([`${configurationPath} declares id ${configuration.id}`]);
    let campaign: KitCampaign;
    try {
      const campaignPath = kitCampaignPathOf(configuration);
      if (!existsSync(join(host.root, campaignPath))) return refused([`No campaign file ${campaignPath}`]);
      campaign = checkKitCampaign(readJson<unknown>(host, campaignPath), campaignPath);
      const recorded = framing?.vm;
      if (recorded !== undefined && (campaign.dockerVm.ncpu !== recorded.ncpu || campaign.dockerVm.memoryBytes !== recorded.memoryBytes || campaign.dockerVm.desktop !== recorded.desktop)) return refused([`${campaignPath} fixes the Docker VM ${JSON.stringify(campaign.dockerVm)}, where ${DOCKER_VM_FILE} has ${JSON.stringify(recorded)}`]);
    } catch (error) {
      if (error instanceof ScoreError) return refused([error.message]);
      throw error;
    }
    // C1 de la revue de #250 : la VM a la mémoire du kit, à l'octet ; le refus
    // tombe avant la pile, sans relevé ni relance consommée.
    const vmIssue = vm === undefined ? undefined : dockerVmProblem(campaign.dockerVm, vm);
    if (vmIssue !== undefined) return refused([vmIssue]);
    ceilingMs = campaign.ceilingMs;
    const used = host.repo.usedRunNames(configuration.id);
    const closed = used.closedUnmerged.map((name) => `The pull request of ${name} was closed without merge: version its outcome before any other run`);
    if (closed.length > 0) return refused(closed);
    const names = [...used.names, ...folders(host, configuration.directory), ...folders(host, `${INTERRUPTIONS}${configuration.id}`)];
    const nameIssue = runNameProblem(request.run, names);
    if (nameIssue !== undefined) return refused([nameIssue]);
    // #250 : les arrêts du budget unique, rangés comme le score les range.
    const stops = configuration.interruptions.filter((path) => {
      const record = readJson<{ cause: string; bench?: { reason: string }; journal?: { file: string } }>(host, `${path}/${INTERRUPTION_FILE}`);
      const journal = record.journal === undefined ? undefined : readFileSync(join(host.root, path, record.journal.file), "utf8");
      const gatewayPath = join(host.root, path, GATEWAY_FILE);
      return inRelaunchBudget(configuration, record, journal, existsSync(gatewayPath) ? readFileSync(gatewayPath, "utf8") : undefined);
    }).length;
    const already = inN({ runs: configuration.runs.length, stops, open: used.open });
    if (already >= campaign.n) return refused([`Configuration ${configuration.id} has ${already} runs in N already, N is ${campaign.n}`]);
    run = request.run;
  } else {
    run = compactStamp(host.now());
  }
  let toolVersion: string;
  let readingSource: Omit<Parameters<typeof conditionsReading>[0], "checkedAt" | "probe"> | undefined;
  if (check === undefined) {
    toolVersion = await host.docker.version(adapter.image, adapter.versionCommand);
    const versionIssue = toolVersionProblem(toolVersion, previousVersions(host, configuration));
    if (versionIssue !== undefined) return refused([versionIssue]);
  } else {
    // Ordre de la revue de conception (cas 7) : les conditions de la machine,
    // puis la pile fournie et ses sondes, puis le prompt minimal.
    const local = await readLocalConditions(host, { adapter, configuration, kit: () => actualKit(host, kitDir), rules: check.rules, ceilingMs: counted ? ceilingMs : undefined });
    readingSource = { configuration: configuration.id, launch: run, expected: check.expected.values, local, control: !counted };
    const checkedAt = host.now().toISOString();
    if (localCategory({ ...readingSource, checkedAt }) !== "conforming") return refuseConditions(host, conditionsReading({ ...readingSource, checkedAt }), { control: !counted, redact: redaction(host, adapter, configuration), secrets: secretsOf(host, adapter, configuration) });
    // Le kit est celui de décembre : une déclaration qui en diffère est une
    // faute du fichier, pas un écart.
    const declared = kitProblems(configuration.kit, kit);
    if (declared.length > 0) return refused(declared);
    toolVersion = local.toolVersion.found as string;
    image = { present: true, ...(local.image.found as { id: string; dockerfileDigest: string }) };
    vm = { ...(local.dockerVm.found as { memoryBytes: number; ncpu: number }), desktop: local.dockerDesktop.found as string };
  }
  if (vm === undefined) throw new Error("The Docker VM was not read");
  const dockerVm = vm;
  // En dernier avant le verrou : un lancement refusé pour une autre raison ne
  // charge aucun modèle.
  let modelServer: ModelServer | undefined;
  if (adapter.network !== undefined) {
    const network = await networkPrerequisites(host, configuration);
    if (network.problems.length > 0) return refused(network.problems);
    modelServer = network.modelServer;
  }
  if (modelServer !== undefined) {
    const serverIssue = serverVersionProblem(modelServer.version, previousServerVersions(host, configuration));
    if (serverIssue !== undefined) {
      await unloadModel(host, configuration.model);
      return refused([serverIssue]);
    }
  }

  const base = counted ? undefined : `${CONTROL_RUNS}/${configuration.id}`;
  const runDir = base === undefined ? `${configuration.directory}/${run}` : `${base}/${run}`;
  const recordDir = base === undefined ? `${INTERRUPTIONS}${configuration.id}/${run}` : `${base}/interruptions/${run}`;

  // Étape 2 : verrou du banc, arrêt de la pile.
  const lock = host.lock.acquire();
  if (!lock.ok) return refused([`The bench lock is held: ${lock.message}`]);
  let phase: "prepare" | "agent" | "finishing" = "prepare";
  let pending: NodeJS.Signals | undefined;
  const agentAbort = new AbortController();
  // Un signal pendant le prompt minimal arrête son conteneur.
  const prepareAbort = new AbortController();
  // Le premier arrêt détecté pendant l'agent l'emporte : un signal après la
  // perte du verrou ne fait pas une interruption, et une commande Docker sans
  // réponse en supprimant le conteneur après un signal ne fait pas une panne
  // du banc (revue de #234). Sinon un arrêt pourrait changer de catégorie,
  // et sortir du budget d'une relance.
  let interruption: NodeJS.Signals | undefined;
  let benchFailure: AgentFacts["benchFailure"];
  // Serveur de modèle trouvé muet pendant l'agent (#236).
  let silent: { availableMemoryBytes: number } | undefined;
  // Mémoire disponible au plus bas pendant l'agent d'un accès local.
  let lowest: number | undefined;
  const sampleMemory = () => {
    if (modelServer === undefined) return;
    try {
      lowest = Math.min(lowest ?? Number.POSITIVE_INFINITY, host.modelServer.availableMemory());
    } catch (error) {
      host.print(`agent-run: the available memory is not read: ${(error as Error).message}`);
    }
  };
  const stopListening = host.signals.listen((signal) => {
    if (phase === "prepare") {
      pending ??= signal;
      prepareAbort.abort();
    } else if (phase === "agent") {
      if (benchFailure === undefined && silent === undefined) interruption ??= signal;
      agentAbort.abort();
    } else host.print(`agent-run: ${signal} received after the end of the agent, the run is finished first`);
  });
  const checkpoint = () => {
    if (pending !== undefined) throw new Aborted(pending);
  };
  const container = `agent-run-${configuration.id}-${run}`.toLowerCase();
  let containerStarted = false;
  const gatewayName = `${container}-gateway`;
  const networkName = `${container}-net`;
  let gatewayStarted = false;
  // Conteneurs de la pile fournie à retirer, avant le réseau du run.
  let stackNames: string[] | undefined;
  // Mémoire de la VM, lue depuis la passerelle du run (#330).
  let vmStart: string | undefined;
  const vmSamples: string[] = [];
  const readVmMemory = async (): Promise<string | undefined> => {
    try {
      const read = await host.providedStack.exec(gatewayName, VM_MEMORY_COMMAND);
      return read.code === 0 ? read.output : undefined;
    } catch {
      return undefined;
    }
  };
  try {
    await host.stack.stop();
    checkpoint();
    const running = await host.docker.benchContainers();
    if (running.length > 0) return refused([`Bench containers still run, stop them first:\n${running.join("\n")}`]);
    // Spec 07 : un lancement refuse de partir s'il reste une pile fournie,
    // qu'il en démarre une ou non.
    const remaining = await leftovers(host.providedStack);
    if (remaining.length > 0) return refused([`Containers of a provided stack remain: npm run migrabench -- agent-run --recover\n${remaining.join("\n")}`]);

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
    const providedStack = framing?.stack;
    if (framing !== undefined) {
      writeFileSync(join(workDir, NOTICE_FILE), renderNotice(readFileSync(join(host.root, NOTICE_TEMPLATE), "utf8"), framing.stack, copy));
      depositSkills(host.root, workDir, framing.skillsDirectory, framing.files);
    }
    checkpoint();

    // Étape 4 : sonde d'isolement à chaque run.
    const memoryBytes = containerMemoryBytes(dockerVm.memoryBytes);
    const credentials = adapter.credentials(configuration.access.mode);
    const containerArgs = (name: string, extra: string[], source = workDir) => ["run", "--name", name, "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", String(memoryBytes), "--pids-limit", String(CONTAINER_PIDS_LIMIT), "--mount", `type=bind,source=${source},target=${AGENT_WORKDIR}`, ...extra];
    const network = adapter.network?.(configuration, host.modelServer.upstream());
    // Avec la pile fournie, ses deux noms ne passent pas par la passerelle.
    const agentEnv = network === undefined ? {} : { ...network.env, ...(providedStack === undefined ? {} : { NO_PROXY: [network.env["NO_PROXY"], providedStack.services.application, providedStack.services.archive].join(",") }) };
    const attachedTo = (name: string) => network === undefined ? [] : ["--network", name, ...Object.entries(agentEnv).flatMap(([name, value]) => ["-e", `${name}=${value}`])];
    const attached = attachedTo(networkName);
    const startGateway = async () => {
      if (network === undefined) return;
      gatewayStarted = true;
      await host.docker.startGateway(gatewayName, networkName, network.rules);
    };
    // Les restes d'un lancement tué avant son état.
    if (network !== undefined) await host.docker.removeGateway(gatewayName, networkName);
    await startGateway();
    const script = network === undefined ? ISOLATION_SCRIPT : GATEWAY_ISOLATION_SCRIPT;
    const relay = network?.rules.relay;
    // $4 le port d'un serveur de modèle, $5 l'hôte d'une API relayée.
    const ports = relay !== undefined ? ["", new URL(relay.upstream).host] : network?.rules.model === undefined ? [] : [host.modelServer.port()];
    // $6 le contenu attendu de /work, kit de cadrage compris, $7 et $8 les
    // fichiers des skills et leurs empreintes.
    const probeArgs = framing === undefined ? ports : [ports[0] ?? "", ports[1] ?? "", `${framing.skillsRoot} brief.md legacy-app ${NOTICE_FILE} `, framing.skillsRoot, skillListing(framing.skillsDirectory, framing.files)];
    const isolation = await host.docker.probe([...containerArgs(`${container}-isolation`, ["--rm", ...attached]), adapter.image, "sh", "-c", script, "isolation", host.root, host.machine.home, host.machine.user, ...probeArgs]);
    const isolationPath = join(journalDir, "isolation.txt");
    writeFileSync(isolationPath, isolation.output);
    if (isolation.code !== 0) return refused([`The isolation probe failed, nothing was launched:\n${isolation.output}`]);
    // Une passerelle neuve pour l'agent : son journal ne porte pas la sonde.
    if (network !== undefined) {
      await host.docker.removeGateway(gatewayName, networkName);
      await startGateway();
    }
    let stackState: RunState["providedStack"];
    if (framing !== undefined && providedStack !== undefined) {
      // Après la passerelle neuve, dont le retrait emporte le réseau du run.
      const logDir = realpathSync(host.temp("agent-run-stack-log-"));
      prepareLogDir(logDir);
      stackNames = [];
      const started = await startStack(host.providedStack, providedStack, { prefix: container, network: networkName, logDir, limits: providedStack.limits }, framing.images);
      stackNames = started.names;
      if (!started.ok) return refused([`The provided stack does not start, out of budget, nothing was launched: ${started.problem}`]);
      const [application, archive] = started.names as [string, string];
      // La position de l'agent : un conteneur détaché, retiré par Docker à sa
      // fin, avec le label de la pile, que --recover retrouve si le lancement
      // est tué (relecture Gemini de #330).
      const probeName = `${container}-stack-probe`;
      try {
        const launched = await host.docker.probe([...containerArgs(probeName, ["--detach", "--rm", "--label", `${PROVIDED_STACK_LABEL}=${container}`, ...attached]), adapter.image, "sh", "-c", `sleep ${STACK_PROBE_LIFETIME_S}`]);
        if (launched.code !== 0) return refused([`The probe of the agent position does not start, nothing was launched: ${launched.output.trim()}`]);
        const agentProbe = await host.providedStack.exec(probeName, ["sh", "-c", curlScript(networkChecks(providedStack))]);
        const dataset = copy.find((file) => file.path === DATASET);
        const dossiers = dataset === undefined ? [] : (JSON.parse(dataset.content) as { dossiers: { number: string }[] }).dossiers.map((dossier) => dossier.number);
        const checked = await checkStack({ docker: host.providedStack, stack: providedStack, values: readMeasureValues(host.root, host.env), names: { application, archive, gateway: gatewayName, agentProbe: probeName }, network: networkName, dossiers, workDir, agentEnv, agentProbe: agentProbe.output });
        const reportPath = join(journalDir, STACK_REPORT_FILE);
        writeFileSync(reportPath, checked.report);
        if (checked.problems.length > 0) return refused(checked.problems);
        stackState = { names: started.names, network: networkName, logDir, reportPath };
        // Sans relevé de la VM avant l'agent, aucun run (relecture Gemini de
        // #330) : rien n'est consommé.
        vmStart = await readVmMemory();
        if (vmStart === undefined || parseVmMemory(vmStart) === undefined) return refused(["The memory of the VM cannot be read before the agent, nothing was launched"]);
      } finally {
        await host.docker.remove(probeName);
      }
    }
    checkpoint();
    let framingState: RunState["framing"];
    if (check !== undefined && readingSource !== undefined) {
      const redact = redaction(host, adapter, configuration);
      const probe = await minimalPrompt(host, { adapter, configuration, prompt: readFileSync(join(host.root, MINIMAL_PROMPT_FILE), "utf8"), rules: check.rules, prefix: container, containerArgs: (name, source, on) => containerArgs(name, attachedTo(on), source), abort: prepareAbort.signal, redact });
      const reading = probe === undefined ? undefined : conditionsReading({ ...readingSource, checkedAt: host.now().toISOString(), probe });
      // Un écart lu avant le signal se verse quand même.
      if (reading?.outcome !== "deviation") checkpoint();
      if (probe === undefined || reading === undefined) return refused(["There is no log of the minimal prompt after its attempts: the served model is not evaluable, nothing was launched and nothing is recorded"]);
      if (reading.outcome !== "conforming") return refuseConditions(host, reading, { control: !counted, redact, secrets: secretsOf(host, adapter, configuration), probe });
      framingState = { ...(framing === undefined ? {} : { kit: framing.kit }), conditions: readingText(reading, redact), probe: probe.log, sessionVersion: check.expected.sessionVersion };
    }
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
      ...(image.id === undefined ? {} : { imageId: image.id }),
      // L'empreinte lue sur l'image, pas celle du disque (relecture de #337).
      ...(image.dockerfileDigest === undefined ? {} : { dockerfileDigest: image.dockerfileDigest }),
      ceilingMs,
      memoryBytes,
      pidsLimit: CONTAINER_PIDS_LIMIT,
      dockerVm,
      loadStart,
      ...(network === undefined ? {} : { gateway: { name: gatewayName, network: networkName, logPath: join(journalDir, GATEWAY_FILE) }, rolloutPath: join(journalDir, ROLLOUT_FILE) }),
      ...(modelServer === undefined ? {} : { modelServer }),
      ...(stackState === undefined ? {} : { providedStack: stackState }),
      ...(framingState === undefined ? {} : { framing: framingState }),
    };
    host.state.write(state);
    phase = "agent";
    const lockLost = () => {
      if (benchFailure === undefined && interruption === undefined && !lock.held()) {
        benchFailure = { reason: "bench-lock-lost", detail: "agent-run no longer holds the bench lock: another tool of the bench may have started the stack, the isolation of the agent is not guaranteed" };
        agentAbort.abort();
      }
    };
    const lockTimer = setInterval(lockLost, host.lockCheckMs ?? LOCK_CHECK_MS);
    // #236 : la passerelle et le serveur de modèle, contrôlés au même rythme.
    let misses = 0;
    let checking = false;
    const watch = async () => {
      if (network === undefined || checking || benchFailure !== undefined || interruption !== undefined || silent !== undefined) return;
      checking = true;
      try {
        if (stackState !== undefined) {
          const sample = await readVmMemory();
          if (sample !== undefined) vmSamples.push(sample);
        }
        if (!(await host.docker.gatewayRunning(gatewayName))) {
          if (benchFailure === undefined && interruption === undefined && !agentEnded) {
            benchFailure = { reason: "gateway-lost", detail: `The gateway of the bench ${gatewayName} no longer runs` };
            agentAbort.abort();
          }
        } else if (modelServer !== undefined) {
          sampleMemory();
          misses = (await host.modelServer.alive()) ? 0 : misses + 1;
          if (misses >= MODEL_SERVER_MISSES && !agentEnded && interruption === undefined) {
            silent = { availableMemoryBytes: host.modelServer.availableMemory() };
            agentAbort.abort();
          }
        }
      } finally {
        checking = false;
      }
    };
    let agentEnded = false;
    const watchTimer = setInterval(() => void watch().catch(() => undefined), host.lockCheckMs ?? LOCK_CHECK_MS);
    const progress = setInterval(() => host.print(`agent-run: ${configuration.id} ${run}, ${elapsed(host.now().getTime() - startedAt.getTime())} elapsed`), PROGRESS_MS);
    const awake = host.machine.keepAwake();
    host.print(`agent-run: ${configuration.id} ${run} started, journal in ${journalPath}`);
    containerStarted = true;
    let exit;
    try {
      exit = await host.docker.runAgent({ args: [...containerArgs(container, [...attached, ...(relay === undefined ? credentials.passed.flatMap((name) => ["-e", name]) : [])]), adapter.image, ...adapter.command(prompt, configuration)], container, workDir, journalPath, stderrPath, ceilingMs, abort: agentAbort.signal });
    } finally {
      agentEnded = true;
      clearInterval(lockTimer);
      clearInterval(watchTimer);
      clearInterval(progress);
      awake();
    }
    lockLost();
    const endedAt = host.now();
    phase = "finishing";
    sampleMemory();
    const collected = await collect(host, adapter, state);
    let modelServerLost: AgentFacts["modelServerLost"];
    if (network !== undefined && interruption === undefined && benchFailure === undefined) {
      if (collected.gateway === undefined) benchFailure = { reason: "gateway-lost", detail: `The log of the gateway ${gatewayName} cannot be read` };
      else if (modelServer !== undefined) {
        const answered = served(modelRequests(collected.gateway)).length > 0;
        let failure = silent !== undefined ? (answered ? "lost" : "unavailable") : serverFailure(collected.gateway, exit.exitCode);
        // Un serveur qui génère encore n'est pas tombé : une erreur que
        // l'agent a pu provoquer ne vaut pas une relance (revue de #236).
        if (silent === undefined && failure !== undefined && (await host.modelServer.generates(configuration.model))) failure = undefined;
        if (failure === "unavailable") benchFailure = { reason: "model-server-unavailable", detail: "The model server did not serve any request of the model" };
        else if (failure === "lost") {
          const log = host.modelServer.log();
          const availableMemoryBytes = silent?.availableMemoryBytes ?? host.modelServer.availableMemory();
          if (log === undefined || log === "") modelServerLost = { availableMemoryBytes };
          else {
            const logPath = join(journalDir, SERVER_LOG_FILE);
            writeFileSync(logPath, log);
            modelServerLost = { logPath, availableMemoryBytes };
            benchFailure = { reason: "model-server-lost", detail: "The model server failed after its first answer" };
          }
        }
      }
    }
    // Relevés sans exception : une commande Docker sans réponse donne
    // « inconnu » ou « non mesuré », et l'état « finishing » s'écrit quand
    // même (relecture Gemini de #330).
    let lostStack: StackLoss | undefined;
    let stackMemory: AgentFacts["providedStackMemory"];
    if (stackState !== undefined) {
      lostStack = await readStackLoss(host, stackState.names);
      const vmEnd = await readVmMemory();
      try {
        const containerOoms: string[] = [];
        const unread: string[] = [];
        for (const name of [container, ...stackState.names, gatewayName]) {
          const read = await host.providedStack.state(name);
          if (read === undefined) unread.push(name);
          else if (read.oomKilled || (name === container && exit.oomKilled)) containerOoms.push(name);
        }
        stackMemory = memoryEvents({ start: vmStart, samples: vmSamples, end: vmEnd, containerOoms, unread });
      } catch (error) {
        stackMemory = { status: "unmeasured", reason: `the state of the containers of the run cannot be read: ${(error as Error).message}`, containerOoms: exit.oomKilled ? [container] : [] };
      }
    }
    const facts: AgentFacts = {
      ...stackLossFacts(lostStack),
      ...(stackMemory === undefined ? {} : { providedStackMemory: stackMemory }),
      ...(modelServerLost === undefined ? {} : { modelServerLost }),
      ...(lowest === undefined ? {} : { minAvailableMemoryBytes: lowest }),
      exit,
      endedAt: endedAt.toISOString(),
      slept: sleptBetween(host.machine.pmsetLog(), startedAt, endedAt),
      ...(interruption === undefined ? {} : { interruption }),
      ...(benchFailure !== undefined ? { benchFailure } : exit.dockerFailure === undefined || interruption !== undefined ? {} : { benchFailure: { reason: "docker-unresponsive" as const, detail: exit.dockerFailure } }),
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
    if (stackNames !== undefined) await removeStack(host.providedStack, stackNames);
    if (gatewayStarted) await host.docker.removeGateway(gatewayName, networkName);
    if (modelServer !== undefined) await unloadModel(host, configuration.model);
    await host.stack.up();
    lock.release();
  }
}

// D3 : un lancement tué sans relevé (SIGKILL, panne de la machine). Pendant
// l'agent, il devient une interruption, signal inconnu, à la dernière
// écriture de son journal ; après la fin de l'agent, le run est fini.
export async function recoverRun(host: Host): Promise<AgentRunResult> {
  const state = host.state.read();
  if (state === undefined) return removeLaunchLeftovers(host);
  const found = loaded(host, state.configurationPath);
  if ("status" in found) return found;
  const { configuration, adapter } = found;
  const lock = host.lock.acquire();
  if (!lock.ok) return refused([`The bench lock is held: ${lock.message}`]);
  try {
    // Le journal de la passerelle et la session, avant de retirer les
    // conteneurs d'un lancement tué.
    if (state.gateway !== undefined) await collect(host, adapter, state);
    // Pendant l'agent, la pile est lue avant d'être retirée : « inconnu » si
    // elle ne se lit pas, jamais « non perdue » sans lecture (relecture
    // Gemini de #330). Sa mémoire n'a pas de relevé après l'agent.
    const stackFacts: Partial<AgentFacts> =
      state.providedStack === undefined || state.phase !== "agent"
        ? {}
        : { ...stackLossFacts(await readStackLoss(host, state.providedStack.names)), providedStackMemory: { status: "unmeasured", reason: "the launch was killed during the agent: the memory of the VM was not read after it", containerOoms: [] } };
    // Même ordre que la fin d'un lancement : agent, pile, passerelle, réseau.
    await host.docker.remove(state.container);
    if (state.providedStack !== undefined) {
      // Le journal d'accès de la pile reste dans son dossier de l'hôte.
      const own = (await leftovers(host.providedStack)).filter((name) => name.startsWith(`${state.container}-`));
      await removeStack(host.providedStack, [...new Set([...state.providedStack.names, ...own])]);
    }
    if (state.gateway !== undefined) {
      const problem = await host.docker.removeGateway(state.gateway.name, state.gateway.network);
      if (problem !== undefined) host.print(`agent-run: ${problem}; remove it before the next launch`);
    }
    if (state.phase === "finishing" && state.agent !== undefined) return finish(host, adapter, configuration, state);
    const journalWritten = existsSync(state.journalPath) ? statSync(state.journalPath).mtime : new Date(state.startedAt);
    const agent: AgentFacts = { ...stackFacts, exit: { exitCode: -1, stoppedAtCeiling: false, oomKilled: false }, endedAt: journalWritten.toISOString(), slept: false, interruption: "unknown", loadEnd: host.machine.load() };
    return finish(host, adapter, configuration, { ...state, phase: "finishing", agent });
  } finally {
    if (state.modelServer !== undefined) await unloadModel(host, configuration.model);
    await host.stack.up();
    lock.release();
  }
}

// Les restes d'un lancement tué avant d'écrire son état (relecture Gemini de
// #330) : sous le verrou du banc, aucun agent-run ne tourne, donc tout
// conteneur et tout réseau nommés `agent-run-…` en sont. Retirés dans l'ordre
// de la fin d'un lancement (agent, sondes, pile, passerelle), puis les
// réseaux ; un réseau qui reste est signalé. La pile de mesure est relancée,
// comme après --recover. Aucun run n'a commencé, rien n'est relevé ; le
// dossier du journal d'accès reste sur l'hôte.
async function removeLaunchLeftovers(host: Host): Promise<AgentRunResult> {
  const lock = host.lock.acquire();
  if (!lock.ok) return refused([`The bench lock is held: ${lock.message}`]);
  try {
    const stack = new Set(await leftovers(host.providedStack));
    const containers = [...new Set([...(await host.docker.launchContainers()), ...stack])];
    const networks = await host.docker.launchNetworks();
    if (containers.length === 0 && networks.length === 0) return refused(["No launch to recover"]);
    const rank = (name: string) => (name.endsWith("-gateway") ? 3 : name.endsWith("-stack-probe") || name.endsWith("-isolation") ? 1 : stack.has(name) ? 2 : 0);
    const ordered = containers.toSorted((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
    for (const name of ordered) await host.providedStack.remove(name);
    const problems: string[] = [];
    for (const network of networks) {
      const problem = await host.docker.removeNetwork(network);
      if (problem !== undefined) problems.push(problem);
    }
    return refused([`No launch to recover: the containers and networks of a launch killed before its state were removed:\n${[...ordered, ...networks].join("\n")}`, ...problems]);
  } finally {
    await host.stack.up();
    lock.release();
  }
}

type StackLoss = Awaited<ReturnType<typeof stackLost>> | { lost: "unknown"; detail: string };

async function readStackLoss(host: Host, names: readonly string[]): Promise<StackLoss> {
  try {
    return await stackLost(host.providedStack, names);
  } catch (error) {
    return { lost: "unknown", detail: `the state of the provided stack cannot be read: ${(error as Error).message}` };
  }
}

function stackLossFacts(loss: StackLoss | undefined): Pick<AgentFacts, "providedStackLost" | "providedStackLostUnknown"> {
  if (loss === undefined || loss.lost === false) return {};
  return loss.lost === true ? { providedStackLost: loss.detail } : { providedStackLostUnknown: loss.detail };
}

// Le journal de la passerelle et les fichiers de session, copiés dans le
// dossier du lancement tant que les conteneurs existent (#236).
async function collect(host: Host, adapter: AgentAdapter, state: RunState): Promise<{ gateway?: string }> {
  if (state.gateway === undefined) return {};
  // Aucune erreur ici ne doit faire d'un run fini un run à reprendre : un
  // fichier qui manque se juge ensuite.
  const attempt = async (what: string, read: () => Promise<string | undefined>): Promise<string | undefined> => {
    try {
      return await read();
    } catch (error) {
      host.print(`agent-run: ${what} not collected: ${(error as Error).message}`);
      return undefined;
    }
  };
  const { name, logPath } = state.gateway;
  const gateway = await attempt("the log of the gateway", () => host.docker.gatewayLog(name));
  if (gateway !== undefined) writeFileSync(logPath, gateway);
  const directory = adapter.sessionDirectory;
  if (directory !== undefined && state.rolloutPath !== undefined) {
    const rollout = await attempt("the session files", () => host.docker.sessionFiles(state.container, directory));
    if (rollout !== undefined) writeFileSync(state.rolloutPath, rollout);
  }
  return gateway === undefined ? {} : { gateway };
}

// Étapes 6 à 9 : contrôle du journal, expurgation, provenance, commit.
// Refaite par --recover si agent-run est tué avant le commit : les dossiers
// du run sont réécrits de zéro, et le run n'est listé qu'une fois.
function finish(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile, state: RunState): AgentRunResult {
  const agent = state.agent as AgentFacts;
  const raw = existsSync(state.journalPath) ? readFileSync(state.journalPath, "utf8") : "";
  const { text: journal, droppedLastLine } = completeJournal(raw);
  const read = (path: string | undefined) => (path !== undefined && existsSync(path) ? readFileSync(path, "utf8") : undefined);
  const gatewayLog = read(state.gateway?.logPath);
  const rolloutText = read(state.rolloutPath);
  const toolLog = adapter.toolLog === undefined ? undefined : read(state.stderrPath);
  const launchRead: LaunchFacts = { ...(gatewayLog === undefined ? {} : { gateway: gatewayLog }), ...(rolloutText === undefined ? {} : { rollout: rolloutText }), ...(toolLog === undefined ? {} : { toolLog }), ...(state.framing === undefined ? {} : { sessionVersion: state.framing.sessionVersion }), modelServerStopped: agent.modelServerLost !== undefined && agent.modelServerLost.logPath === undefined, journal, exitCode: agent.exit.exitCode, stoppedAtCeiling: agent.exit.stoppedAtCeiling, oomKilled: agent.exit.oomKilled, slept: agent.slept, ...(agent.interruption === undefined ? {} : { interruption: agent.interruption }), ...(agent.benchFailure === undefined ? {} : { benchFailure: agent.benchFailure }) };
  const outcome = classify(adapter, configuration, launchRead);
  const deviation = state.framing === undefined ? undefined : framedDeviation(adapter, configuration, launchRead);
  // La version que montre la session : absente, elle est dite non vérifiée,
  // jamais conforme.
  const sessionVersion = state.framing === undefined ? undefined : { expected: state.framing.sessionVersion, found: adapter.readSession(journal, toolLog === undefined ? {} : { toolLog }).toolVersion ?? "unverified" };

  const secrets = secretsOf(host, adapter, configuration);
  const replacements = journalReplacements(host, secrets, state.workDir, journal);
  const redactedFile = (path: string | undefined) => (path !== undefined && existsSync(path) ? redactLog(readFileSync(path, "utf8"), replacements).text : undefined);
  const redacted = redactLog(journal, replacements);
  const isolation = redactedFile(state.isolationPath);
  const stderr = redactedFile(state.stderrPath) ?? "";
  const journalFile = { file: adapter.journalName, digest: cited(sha256(redacted.text)), droppedLastLine, redactions: redacted.counts };
  // Ce que le relevé cite à côté du journal (#236), expurgé comme lui.
  const beside: Record<string, string> = {};
  const sources: [string, string | undefined][] = [[GATEWAY_FILE, state.gateway?.logPath], [ROLLOUT_FILE, state.rolloutPath], [SERVER_LOG_FILE, agent.modelServerLost?.logPath]];
  // La pile fournie (#311) : le relevé de ses contrôles et son journal d'accès.
  const stackLogs = state.providedStack === undefined || !existsSync(state.providedStack.logDir) ? [] : readdirSync(state.providedStack.logDir).toSorted().map((file) => `${STACK_LOG_FOLDER}/${file}`);
  if (state.providedStack !== undefined) {
    sources.push([STACK_REPORT_FILE, state.providedStack.reportPath]);
    for (const name of stackLogs) sources.push([name, join(state.providedStack.logDir, name.slice(STACK_LOG_FOLDER.length + 1))]);
  }
  if (adapter.toolLog !== undefined) sources.push([adapter.toolLog, state.stderrPath]);
  for (const [name, path] of sources) {
    const content = redactedFile(path);
    if (content !== undefined) beside[name] = content;
  }
  // Expurgés avant d'être cités par le relevé : versionnés tels quels, à
  // l'empreinte qu'il donne.
  if (state.framing !== undefined) {
    beside[CONDITIONS_FILE] = state.framing.conditions;
    beside[PROBE_GATEWAY_FILE] = state.framing.probe;
  }
  const refOf = (name: string) => (beside[name] === undefined ? undefined : { file: name, digest: cited(sha256(beside[name])) });
  const evidence = {
    ...(refOf(GATEWAY_FILE) === undefined ? {} : { gateway: refOf(GATEWAY_FILE) }),
    ...(refOf(ROLLOUT_FILE) === undefined ? {} : { rollout: refOf(ROLLOUT_FILE) }),
    ...(adapter.toolLog === undefined || refOf(adapter.toolLog) === undefined ? {} : { toolLog: refOf(adapter.toolLog) }),
    ...(state.modelServer === undefined ? {} : { modelServer: withLowestMemory(state.modelServer, agent.minAvailableMemoryBytes) }),
  };
  const lost = refOf(SERVER_LOG_FILE) === undefined ? undefined : { log: refOf(SERVER_LOG_FILE), memory: { availableBytes: agent.modelServerLost?.availableMemoryBytes } };
  const stackFacts = state.providedStack === undefined ? {} : { providedStack: { ...(agent.providedStackLostUnknown !== undefined ? { lost: "unknown", detail: agent.providedStackLostUnknown } : agent.providedStackLost !== undefined ? { lost: true, detail: agent.providedStackLost } : { lost: false }), accessLog: stackLogs.flatMap((name) => refOf(name) ?? []), ...(agent.providedStackMemory === undefined ? {} : { memory: agent.providedStackMemory }) } };
  const tiers = state.framing === undefined ? undefined : tiersOf(gatewayLog);
  const framingFacts = state.framing === undefined ? {} : { ...(state.framing.kit === undefined ? {} : { framingKit: state.framing.kit }), conditions: refOf(CONDITIONS_FILE), sessionVersion, ...(deviation === undefined ? {} : { deviation }), ...(tiers === undefined ? {} : { serviceTiers: tiers }) };
  const facts = { ...launchFacts(adapter, configuration, state, agent, journal), ...evidence, ...stackFacts, ...framingFacts };

  const delivered = outcome.kind === "run" || outcome.kind === "substituted";
  const dir = delivered ? state.runDir : state.recordDir;
  const written: Record<string, string> = {};
  if (delivered) {
    written[`provenance/${adapter.journalName}`] = redacted.text;
    if (isolation !== undefined) written["provenance/isolation.txt"] = isolation;
    for (const [name, content] of Object.entries(beside)) written[`provenance/${name}`] = content;
  } else {
    Object.assign(written, beside);
    if (redacted.text !== "") written[adapter.journalName] = redacted.text;
    if (outcome.kind === "bench") written["diagnostic.txt"] = diagnosticOf(outcome.detail, stderr);
    if (isolation !== undefined) written["isolation.txt"] = isolation;
    const stop = stopRecord(outcome, state, agent, facts, journalFile, written["diagnostic.txt"]);
    if (outcome.kind === "bench" && outcome.reason === "model-server-lost" && "bench" in stop) Object.assign(stop.bench as object, { modelServer: lost });
    written[INTERRUPTION_FILE] = `${JSON.stringify(stop, null, 2)}\n`;
  }
  // Aucun secret ni l'adresse du compte dans ce qui va être versionné :
  // vérifié avant d'écrire quoi que ce soit.
  for (const [path, content] of Object.entries(written)) {
    for (const { label, value } of secrets) if (content.includes(value)) throw new Error(`${label} is still in ${dir}/${path}: nothing is written`);
  }
  rmSync(join(host.root, dir), { recursive: true, force: true });
  if (delivered) {
    const delivery = copyDelivery({ work: state.workDir, delivery: DELIVERY, dest: join(host.root, dir, MEASURED_FOLDER), secrets });
    const record = { format: AGENT_RUN_FORMAT, configuration: configuration.id, run: state.run, kit: state.kit, startedAt: state.startedAt, endedAt: agent.endedAt, stoppedAtCeiling: agent.exit.stoppedAtCeiling, ...(outcome.kind === "run" && outcome.stoppedBy !== undefined ? { stoppedBy: outcome.stoppedBy } : {}), outcome, ...facts, journal: journalFile, delivery };
    written[AGENT_RUN_FILE] = `${JSON.stringify(record, null, 2)}\n`;
  }
  for (const [path, content] of Object.entries(written)) {
    mkdirSync(dirname(join(host.root, dir, path)), { recursive: true });
    writeFileSync(join(host.root, dir, path), content);
  }
  const paths = [dir];
  if (state.mode === "counted") {
    // B4 : agent-run liste le run dans la configuration, dans le même commit.
    const list = outcome.kind === "run" ? "runs" : outcome.kind === "substituted" ? "substituted" : "interruptions";
    const file = readJson<ConfigurationFile>(host, state.configurationPath);
    if (!file[list].includes(dir)) file[list] = [...file[list], dir];
    writeFileSync(join(host.root, state.configurationPath), `${JSON.stringify(file, null, 2)}\n`);
    paths.push(state.configurationPath);
  }
  const commit = host.repo.commit(paths, commitMessage(outcome, state, configuration.id));
  if (state.mode === "counted") host.repo.push();
  host.state.clear();
  host.print(`agent-run: ${configuration.id} ${state.run}: ${outcome.kind}, committed ${commit}`);
  if (tiers !== undefined) host.print(`agent-run: ${configuration.id} ${state.run}: service tiers ${tiers.join(", ")}`);
  if (sessionVersion?.found === "unverified") host.print(`agent-run: ${configuration.id} ${state.run}: the session shows no version of the tool, unverified`);
  if (deviation !== undefined) host.print(`agent-run: ${configuration.id} ${state.run} shows ${JSON.stringify(deviation)}, a deviation: every framed launch is now refused, the campaign is stopped`);
  return { status: "done", outcome, ...(delivered ? { runDir: dir } : { recordDir: dir }), commit };
}

function withLowestMemory(server: ModelServer, lowest: number | undefined): ModelServer {
  return server.memory === undefined || lowest === undefined ? server : { ...server, memory: { ...server.memory, minAvailableDuringRunBytes: lowest } };
}

// Provenance commune aux deux relevés (étape 8).
function launchFacts(adapter: AgentAdapter, configuration: ConfigurationFile, state: RunState, agent: AgentFacts, journal: string) {
  const journalToolVersion = adapter.readSession(journal).toolVersion;
  return {
    mode: state.mode,
    benchCommit: state.benchCommit,
    tool: configuration.tool,
    toolVersion: state.toolVersion,
    ...(journalToolVersion === undefined ? {} : { journalToolVersion }),
    image: { name: state.image, ...(state.imageId === undefined ? {} : { id: state.imageId }), ...(state.dockerfileDigest === undefined ? {} : { dockerfileDigest: state.dockerfileDigest }) },
    model: configuration.model,
    effort: configuration.effort,
    access: configuration.access,
    ceilingMs: state.ceilingMs,
    durationMs: Date.parse(agent.endedAt) - Date.parse(state.startedAt),
    exitCode: agent.exit.exitCode,
    oomKilled: agent.exit.oomKilled,
    container: { memoryBytes: state.memoryBytes, pidsLimit: state.pidsLimit },
    ...(state.dockerVm === undefined ? {} : { docker: { vmMemoryBytes: state.dockerVm.memoryBytes, desktop: state.dockerVm.desktop, ...(state.framing === undefined ? {} : { ncpu: state.dockerVm.ncpu }) } }),
    machineLoad: { start: state.loadStart, end: agent.loadEnd },
  };
}

// Relevé d'une interruption ou d'une panne du banc (`interruption/1`).
function stopRecord(outcome: Extract<Outcome, { kind: "interrupted" | "bench" }>, state: RunState, agent: AgentFacts, facts: ReturnType<typeof launchFacts>, journalFile: { file: string; digest: string; droppedLastLine: boolean; redactions: Record<string, number> }, diagnostic: string | undefined) {
  return {
    format: INTERRUPTION_FORMAT,
    configuration: state.configuration,
    run: state.run,
    kit: state.kit,
    startedAt: state.startedAt,
    stoppedAt: agent.endedAt,
    cause: outcome.kind === "bench" ? "bench" : "interrupted",
    ...(outcome.kind === "interrupted" ? { signal: outcome.signal } : { bench: { reason: outcome.reason, diagnostic: { file: "diagnostic.txt", digest: cited(sha256(diagnostic ?? "")) } } }),
    ...(journalFile.digest === cited(sha256("")) ? {} : { journal: { file: journalFile.file, digest: journalFile.digest } }),
    droppedLastLine: journalFile.droppedLastLine,
    journalRedactions: journalFile.redactions,
    ...facts,
  };
}

function commitMessage(outcome: Outcome, state: RunState, configuration: string): string {
  const counted = state.mode === "counted";
  if (outcome.kind === "run" || outcome.kind === "substituted") return `${counted ? "feat(candidates)" : "test(control-runs)"}: raw output of ${configuration} ${state.run} (${outcome.kind})`;
  const what = outcome.kind === "bench" ? `bench failure ${outcome.reason}` : `interrupted by ${outcome.signal}`;
  return `${counted ? "chore(interruptions)" : "test(control-runs)"}: ${configuration} ${state.run} ${what}`;
}

function diagnosticOf(detail: string, stderr: string): string {
  return `${detail}\n${stderr === "" ? "" : `\nstderr of the agent container:\n${stderr}`}`;
}

// Secrets passés au conteneur, et adresses des comptes de campagne (étape 7).
function secretsOf(host: Host, adapter: AgentAdapter, configuration: ConfigurationFile): Secret[] {
  const secrets = adapter.credentials(configuration.access.mode).passed.map((name) => ({ label: adapter.secretLabels[name] ?? `<${name}>`, value: host.env[name] ?? "" }));
  return [...secrets, ...campaignAccountSecrets(host.env)].filter(({ value }) => value !== "");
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

// Versions du serveur de modèle des runs et relevés déjà versionnés (#236).
function previousServerVersions(host: Host, configuration: ConfigurationFile): string[] {
  const records = [...configuration.runs, ...configuration.substituted].map((run) => `${run}/${AGENT_RUN_FILE}`).concat(configuration.interruptions.map((path) => `${path}/${INTERRUPTION_FILE}`));
  return records.flatMap((path) => {
    if (!existsSync(join(host.root, path))) return [];
    const version = readJson<{ modelServer?: { version?: unknown } }>(host, path).modelServer?.version;
    return typeof version === "string" ? [version] : [];
  });
}

// Image de l'adaptateur, avec l'empreinte de son Dockerfile en label (A3).
export async function buildImage(host: Host, tool: string): Promise<void> {
  const adapter = ADAPTERS.get(tool);
  if (adapter === undefined) throw new Error(`No adapter for tool ${tool}`);
  await host.docker.build(adapter.image, adapter.dockerfileDir, { [DOCKERFILE_LABEL]: imageDigest(host.root, adapter.dockerfileDir) });
  if (adapter.network !== undefined) await host.docker.build(GATEWAY_IMAGE, GATEWAY_DIRECTORY, { [DOCKERFILE_LABEL]: imageDigest(host.root, GATEWAY_DIRECTORY) });
}

// Dossiers des couches construites par les Dockerfiles de la pile (#311, cas
// 6 a) : examinés une fois, à la construction ; chaque run vérifie ensuite
// l'identifiant des images. ROOT.war est compressé : son contenu est examiné
// déplié, à chaque run, dans le `docker diff` de l'application (cas 6 b).
const BUILT_FOLDERS = { application: ["/usr/local/tomcat/conf", "/usr/local/tomcat/webapps"], archive: ["/app"] } as const;

export type ProvidedStackBuild = { status: "built"; images: StackLaunch["images"]; examined: number } | { status: "refused"; problems: string[] };

// `agent-run --build-provided-stack` : les deux images de la pile, depuis un
// dossier temporaire, jamais la racine du dépôt. Le contexte, puis les
// fichiers des couches construites, passent par la sonde des valeurs ; une
// valeur trouvée fait refuser, et retirer les images.
export async function buildProvidedStack(host: Host): Promise<ProvidedStackBuild> {
  const stack = parseProvidedStack(readFileSync(join(host.root, PROVIDED_STACK_FILE), "utf8"));
  const values = readMeasureValues(host.root, host.env);
  const files = buildContext(host.root, stack, host.legacyCopy());
  const inContext = valueProblems(probeValues(values, files.map((file) => ({ source: file.path, content: file.content }))), "the build context of the provided stack");
  if (inContext.length > 0) return { status: "refused", problems: inContext };
  const dir = writeContext(files);
  try {
    for (const service of ["application", "archive"] as const) await host.docker.buildContext(PROVIDED_IMAGES[service], dir, `${service}.Dockerfile`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const material: Material[] = [];
  const empty: string[] = [];
  for (const service of ["application", "archive"] as const) {
    const name = `provided-stack-examined-${service}`;
    await host.providedStack.remove(name);
    const created = await host.providedStack.run(["create", "--name", name, PROVIDED_IMAGES[service]]);
    if (created.code !== 0) return { status: "refused", problems: [`docker create of ${PROVIDED_IMAGES[service]} failed: ${created.output.trim()}`] };
    try {
      for (const path of BUILT_FOLDERS[service]) {
        const found = await host.providedStack.copyOut(name, path);
        if (found === undefined) empty.push(`docker cp of ${name}:${path} cannot be read`);
        else if (found.length === 0) empty.push(`Nothing to examine in ${name}:${path}`);
        else material.push(...found);
      }
    } finally {
      await host.providedStack.remove(name);
    }
  }
  const inImages = [...empty, ...valueProblems(probeValues(values, material), "an image of the provided stack")];
  if (inImages.length > 0) {
    for (const service of ["application", "archive"] as const) await host.docker.removeImage(PROVIDED_IMAGES[service]);
    return { status: "refused", problems: inImages };
  }
  const application = await host.providedStack.imageId(PROVIDED_IMAGES.application);
  const archive = await host.providedStack.imageId(PROVIDED_IMAGES.archive);
  if (application === undefined || archive === undefined) return { status: "refused", problems: ["The images of the provided stack have no identifier after their build"] };
  const images = { application, archive };
  host.print(`agent-run: provided stack built, ${files.length + material.length} files examined: ${PROVIDED_IMAGES.application} ${images.application}, ${PROVIDED_IMAGES.archive} ${images.archive}`);
  return { status: "built", images, examined: files.length + material.length };
}

function valueProblems(report: ReturnType<typeof probeValues>, where: string): string[] {
  if (report.status === "unevaluable") return [`The value probe cannot evaluate ${where}: ${report.reason}`];
  return report.found.map(({ kind, source }) => `A value of the measure is in ${where}: ${kind} in ${source}`);
}

// Les relevés versionnés des runs (configurations et runs de contrôle), et
// les décisions de Karim après un OOM ou une mémoire non mesurée (#330).
function campaignStop(host: Host): string[] {
  const decisionsPath = join(host.root, MEMORY_DECISIONS_FILE);
  let decided: string[] = [];
  if (existsSync(decisionsPath)) {
    const file = JSON.parse(readFileSync(decisionsPath, "utf8")) as { format?: unknown; decisions?: { run: string }[] };
    if (file.format !== MEMORY_DECISIONS_FORMAT || !Array.isArray(file.decisions)) return [`${MEMORY_DECISIONS_FILE}: format must be ${MEMORY_DECISIONS_FORMAT}`];
    decided = file.decisions.map((decision) => decision.run);
  }
  const records: { path: string; record: { providedStack?: { memory?: unknown } } }[] = [];
  const add = (path: string, file: string) => {
    if (existsSync(join(host.root, path, file))) records.push({ path, record: readJson(host, `${path}/${file}`) });
  };
  const configurations = join(host.root, CONFIGURATIONS);
  for (const name of existsSync(configurations) ? readdirSync(configurations).filter((file) => file.endsWith(".json")).toSorted() : []) {
    const configuration = readJson<Partial<ConfigurationFile>>(host, `${CONFIGURATIONS}/${name}`);
    for (const path of [...(configuration.runs ?? []), ...(configuration.substituted ?? [])]) add(path, AGENT_RUN_FILE);
    for (const path of configuration.interruptions ?? []) add(path, INTERRUPTION_FILE);
  }
  const controls = join(host.root, CONTROL_RUNS);
  if (existsSync(controls)) {
    for (const entry of readdirSync(controls, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const dir = join(entry.parentPath, entry.name).slice(host.root.length + 1);
      if (dir.endsWith(`/${AGENT_RUN_FILE}`)) add(dir.slice(0, -AGENT_RUN_FILE.length - 1), AGENT_RUN_FILE);
      else if (dir.endsWith(`/${INTERRUPTION_FILE}`)) add(dir.slice(0, -INTERRUPTION_FILE.length - 1), INTERRUPTION_FILE);
    }
  }
  return campaignStopProblems(records, decided);
}
