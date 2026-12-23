// Le contrôle des conditions d'un lancement cadré (#312, spec 07, « Le
// contrôle des conditions » ; revue de conception, cas 1 à 5, 9 et 12,
// arbitrages de Karim du 15/12). Le relevé suit le format du score
// (score/conditions.ts), qui refait la comparaison sans croire ce relevé.
//
// - Valeurs attendues : les cinq runs sans cadrage de l'outil, dans la
//   campagne AS-IS ; un désaccord ou un autre nombre de runs refuse.
// - Onze conditions se lisent sur la machine, trois essais au plus, à 60 s.
// - Le modèle et le niveau de service servis se lisent dans le journal d'une
//   passerelle à part, qui relaie le prompt minimal envoyé par l'outil
//   épinglé : le banc n'écrit aucune requête au modèle.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { AGENT_RUN_FILE, type ConfigurationFile, type Kit, WITH_FRAMING } from "../../score/configuration.ts";
import { CONDITION_NAMES, CONDITIONS_FORMAT, type ConditionName, type ConditionsReading, type ConditionValues, expectedConditions, PROBE_GATEWAY_FILE, readingCategory, refusedRequests, servedConditions } from "../../score/conditions.ts";
import { jsonLines } from "../../score/cost.ts";
import { ScoreError } from "../../score/input.ts";
import { CONTAINER_PIDS_LIMIT, containerMemoryBytes } from "../../score/kit-campaign.ts";
import { GATEWAY_FILE } from "../../score/session-models.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import type { AgentAdapter } from "../agents/adapter.ts";
import type { GatewayRules } from "../agents/gateway/gateway.ts";
import type { Host } from "./host.ts";

export const AS_IS_CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";
const EXPECTED_RUNS = 5;
export const ATTEMPTS = 3;
export const ATTEMPT_DELAY_MS = 60_000;
// Le prompt minimal demande un mot : au-delà, l'essai a échoué.
const MINIMAL_PROMPT_CEILING_MS = 10 * 60_000;

type Attempt = { at: string; result: string };
type LocalName = Exclude<ConditionName, "servedModels" | "serviceTiers">;
interface ConditionRead {
  found?: unknown;
  attempts: Attempt[];
}
export type LocalConditions = Record<LocalName, ConditionRead>;

export interface Expected {
  values: ConditionValues;
  // Version que montrent les sessions des cinq runs (cas 5).
  sessionVersion: string;
}

const READ = "read";
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function expectedOf(root: string, adapter: AgentAdapter, ncpu: number): Expected {
  const read = (path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined);
  const directory = "results/configurations";
  const plain = readdirSync(join(root, directory))
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(join(root, directory, name), "utf8")) as ConfigurationFile)
    .filter((file) => file.tool === adapter.tool && file.framing !== WITH_FRAMING && file.campaign === AS_IS_CAMPAIGN);
  const [configuration] = plain;
  if (configuration === undefined || plain.length !== 1) throw new ScoreError(`${plain.length} configurations without framing of ${adapter.tool} are in ${AS_IS_CAMPAIGN}, where one gives the expected conditions`);
  if (configuration.runs.length !== EXPECTED_RUNS) throw new ScoreError(`${configuration.id} has ${configuration.runs.length} runs, where the expected conditions are read in five`);
  const runs = configuration.runs.map((path) => {
    const [record, gateway] = [read(`${path}/${AGENT_RUN_FILE}`), read(`${path}/provenance/${GATEWAY_FILE}`)];
    return { path, ...(record === undefined ? {} : { record }), ...(gateway === undefined ? {} : { gateway }) };
  });
  const values = expectedConditions(runs, { dockerVm: { ncpu } });
  for (const name of ["servedModels", "serviceTiers"] as const) {
    const count = (values[name] as unknown[]).length;
    if (count !== 1) throw new ScoreError(`The runs without framing give ${count} values of ${name}, where one is expected`);
  }
  const versions = [
    ...new Set(
      configuration.runs.map((path) => {
        const toolLog = adapter.toolLog === undefined ? undefined : read(`${path}/provenance/${adapter.toolLog}`);
        return adapter.readSession(read(`${path}/provenance/${adapter.journalName}`) ?? "", toolLog === undefined ? {} : { toolLog }).toolVersion;
      }),
    ),
  ];
  const [sessionVersion] = versions;
  if (sessionVersion === undefined || versions.length !== 1) throw new ScoreError(`The sessions of the runs without framing do not give one version of ${adapter.tool}: ${versions.map((version) => version ?? "none").join(", ")}`);
  return { values, sessionVersion };
}

// Une lecture, refaite après une erreur (Docker, disque).
async function attempted<T>(host: Host, read: () => T | Promise<T>): Promise<{ value?: T; attempts: Attempt[] }> {
  const attempts: Attempt[] = [];
  for (let count = 1; ; count += 1) {
    const at = host.now().toISOString();
    try {
      const value = await read();
      attempts.push({ at, result: READ });
      return { value, attempts };
    } catch (error) {
      attempts.push({ at, result: `error: ${message(error)}` });
    }
    if (count === ATTEMPTS) return { attempts };
    await host.wait(ATTEMPT_DELAY_MS);
  }
}

export interface LocalSource {
  adapter: AgentAdapter;
  configuration: ConfigurationFile;
  kit: () => Kit;
  rules: GatewayRules;
  // Absent pour un run de contrôle, qui garde son plafond de sécurité (cas 9).
  ceilingMs: number | undefined;
}

export async function readLocalConditions(host: Host, { adapter, configuration, kit, rules, ceilingMs }: LocalSource): Promise<LocalConditions> {
  const now = (result: string): Attempt[] => [{ at: host.now().toISOString(), result }];
  const known = (found: unknown): ConditionRead => ({ found, attempts: now(READ) });
  // La valeur est lue, mais incomplète : dit, et laissée absente.
  const partial = (attempts: Attempt[], missing: string): ConditionRead => ({ attempts: attempts.map((attempt) => (attempt.result === READ ? { ...attempt, result: missing } : attempt)) });

  const image = await attempted(host, () => host.docker.image(adapter.image));
  const { present, id, dockerfileDigest } = image.value ?? { present: false };
  const imageRead: ConditionRead = image.value === undefined ? { attempts: image.attempts } : !present ? partial(image.attempts, "the image is absent") : id === undefined ? partial(image.attempts, "the image gives no identifier") : { found: { id, dockerfileDigest: dockerfileDigest ?? null }, attempts: image.attempts };
  // Sans l'image, `docker run` irait la chercher sur un registre.
  let toolVersion: ConditionRead;
  if (!present) toolVersion = { attempts: now(image.value === undefined ? "not read: the image cannot be read" : "not read: the image is absent") };
  else {
    const version = await attempted(host, () => host.docker.version(adapter.image, adapter.versionCommand));
    toolVersion = version.value === undefined ? { attempts: version.attempts } : version.value === "" ? partial(version.attempts, "the tool gives no version") : { found: version.value, attempts: version.attempts };
  }
  const vm = await attempted(host, () => host.docker.vm());
  const ofVm = (found: (value: NonNullable<typeof vm.value>) => unknown): ConditionRead => (vm.value === undefined ? { attempts: vm.attempts } : { found: found(vm.value), attempts: vm.attempts });
  const files = await attempted(host, kit);
  return {
    toolVersion,
    image: imageRead,
    kit: files.value === undefined ? { attempts: files.attempts } : { found: files.value, attempts: files.attempts },
    model: known(configuration.model),
    effort: known(configuration.effort),
    access: known(configuration.access),
    ceilingMs: ceilingMs === undefined ? { attempts: now("not compared: a control run keeps its safety ceiling") } : known(ceilingMs),
    gatewayRules: known(rules),
    container: ofVm(({ memoryBytes }) => ({ memoryBytes: containerMemoryBytes(memoryBytes), pidsLimit: CONTAINER_PIDS_LIMIT })),
    dockerVm: vm.value !== undefined && vm.value.ncpu === undefined ? partial(vm.attempts, "Docker gives no number of processors") : ofVm(({ memoryBytes, ncpu }) => ({ memoryBytes, ncpu })),
    dockerDesktop: ofVm(({ desktop }) => desktop),
  };
}

export interface Probe {
  // Journaux de la passerelle de chaque essai, bout à bout.
  log: string;
  attempts: Attempt[];
}

export interface MinimalPrompt {
  adapter: AgentAdapter;
  configuration: ConfigurationFile;
  prompt: string;
  rules: GatewayRules;
  // Nom du conteneur de l'agent, dont ceux de la sonde dérivent : --recover
  // les retrouve.
  prefix: string;
  // Le `docker run` de l'agent, avec un autre nom, dossier et réseau.
  containerArgs: (name: string, workDir: string, network: string) => string[];
  abort: AbortSignal;
  redact: (text: string) => string;
}

// Ce que dit un essai, et s'il se refait : réseau, disque et 5xx seulement ;
// jamais après une réponse 200, un 429, un 401 ou un refus de la passerelle.
function judged(log: string, exitCode: number): { result: string; again: boolean } {
  const requests = log.split("\n").flatMap((line) => jsonLines(line) ?? []).filter((line) => line["kind"] === "request");
  const refusals = refusedRequests(log);
  if (refusals.length > 0) return { result: `refused by the gateway: ${[...new Set(refusals)].join("; ")}`, again: false };
  if (requests.some((line) => line["status"] === 200)) return { result: READ, again: false };
  if (requests.length === 0) return { result: `no request of the model in the log of the gateway, exit code ${exitCode}`, again: true };
  const statuses = [...new Set(requests.map((line) => line["status"]))];
  const passing = statuses.every((status) => typeof status !== "number" || status >= 500);
  return { result: `no answer 200: status ${statuses.map((status) => String(status ?? "none")).join(", ")}`, again: passing };
}

// Absent si aucune passerelle n'a donné de journal : il n'y a rien à verser.
export async function minimalPrompt(host: Host, { adapter, configuration, prompt, rules, prefix, containerArgs, abort, redact }: MinimalPrompt): Promise<Probe | undefined> {
  const name = `${prefix}-conditions`;
  const [gateway, network] = [`${name}-gateway`, `${name}-net`];
  const attempts: Attempt[] = [];
  const logs: string[] = [];
  for (let count = 1; count <= ATTEMPTS && !abort.aborted; count += 1) {
    if (count > 1) await interruptible(host.wait(ATTEMPT_DELAY_MS), abort);
    if (abort.aborted) break;
    const at = host.now().toISOString();
    let again = true;
    try {
      await host.docker.removeGateway(gateway, network);
      await host.docker.startGateway(gateway, network, rules);
      const workDir = realpathSync(host.temp("agent-run-conditions-"));
      const output = realpathSync(host.temp("agent-run-conditions-log-"));
      const exit = await host.docker.runAgent({ args: [...containerArgs(name, workDir, network), adapter.image, ...adapter.command(prompt, configuration)], container: name, workDir, journalPath: join(output, adapter.journalName), stderrPath: join(output, "stderr.txt"), ceilingMs: MINIMAL_PROMPT_CEILING_MS, abort });
      const log = await host.docker.gatewayLog(gateway);
      if (log === undefined || log === "") throw new Error("the log of the gateway cannot be read");
      const text = redact(log);
      logs.push(text.endsWith("\n") ? text : `${text}\n`);
      const said = judged(text, exit.exitCode);
      attempts.push({ at, result: said.result });
      again = said.again;
    } catch (error) {
      attempts.push({ at, result: redact(`error: ${message(error)}`) });
    } finally {
      // Un nettoyage qui échoue ne fait pas perdre ce que l'essai a lu.
      for (const clean of [() => host.docker.remove(name), () => host.docker.removeGateway(gateway, network)]) {
        try {
          await clean();
        } catch (error) {
          host.print(`agent-run: the minimal prompt is not cleaned up: ${message(error)}`);
        }
      }
    }
    if (!again) break;
  }
  return logs.length === 0 ? undefined : { log: logs.join(""), attempts };
}

async function interruptible(wait: Promise<void>, abort: AbortSignal): Promise<void> {
  let stop = () => {};
  const aborted = new Promise<void>((resolve) => (stop = resolve));
  abort.addEventListener("abort", stop, { once: true });
  await Promise.race([wait, aborted]);
  abort.removeEventListener("abort", stop);
}

// Cas 3 : une réponse 200 d'un autre modèle est un écart, même à côté d'une
// réponse sans modèle servi, que le lecteur du score refuse de lire ; celle-ci
// seule laisse la condition absente.
function served(log: string, expected: ConditionValues): ReturnType<typeof servedConditions> {
  try {
    return servedConditions(log);
  } catch (error) {
    if (!(error instanceof ScoreError)) throw error;
    const named = log.split("\n").flatMap((line) => jsonLines(line) ?? []).filter((line) => line["kind"] === "request" && line["status"] === 200).flatMap((line) => (typeof line["served"] === "string" ? [line["served"]] : []));
    const servedModels = [...new Set(named)].toSorted();
    return servedModels.every((model) => (expected.servedModels as string[]).includes(model)) ? {} : { servedModels };
  }
}

export interface ReadingSource {
  configuration: string;
  launch: string;
  checkedAt: string;
  expected: ConditionValues;
  local: LocalConditions;
  // Un run de contrôle : son plafond n'est pas comparé (cas 9).
  control: boolean;
  probe?: Probe;
}

// La catégorie, sans les conditions qui ne se comparent pas à ce stade.
function categoryWithout(skipped: readonly ConditionName[], reading: ConditionsReading, expected: ConditionValues, refusals: readonly string[] = []): ConditionsReading["outcome"] {
  return readingCategory({ ...reading, conditions: reading.conditions.map((entry) => (skipped.includes(entry.name) ? { ...entry, found: entry.expected } : entry)) }, expected, refusals);
}
const uncompared = (control: boolean): ConditionName[] => (control ? ["ceilingMs"] : []);

export function conditionsReading({ configuration, launch, checkedAt, expected, local, control, probe }: ReadingSource): ConditionsReading {
  const answers = probe === undefined ? {} : served(probe.log, expected);
  const attempts = probe?.attempts ?? [{ at: checkedAt, result: "minimal prompt not sent" }];
  const reads: Record<ConditionName, ConditionRead> = {
    ...local,
    servedModels: { ...(answers.servedModels === undefined ? {} : { found: answers.servedModels }), attempts },
    serviceTiers: { ...(answers.serviceTiers === undefined ? {} : { found: answers.serviceTiers }), attempts },
  };
  const conditions = CONDITION_NAMES.map((name) => ({ name, expected: expected[name], ...(reads[name].found === undefined ? {} : { found: reads[name].found }), attempts: reads[name].attempts }));
  const reading: ConditionsReading = { format: CONDITIONS_FORMAT, configuration, launch, checkedAt, outcome: "unverified", conditions, ...(probe === undefined ? {} : { probe: { gateway: { file: PROBE_GATEWAY_FILE, digest: cited(sha256(probe.log)) } } }) };
  return { ...reading, outcome: categoryWithout(uncompared(control), reading, expected, probe === undefined ? [] : refusedRequests(probe.log)) };
}

// Les onze conditions lues avant le prompt minimal, sans lui : un écart ou une
// valeur absente arrête là, sans consommer l'accès.
export function localCategory(source: Omit<ReadingSource, "probe">): ConditionsReading["outcome"] {
  return categoryWithout(["servedModels", "serviceTiers", ...uncompared(source.control)], conditionsReading(source), source.expected);
}
