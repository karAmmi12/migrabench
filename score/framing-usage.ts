// Usage du cadrage par un run cadré (#315 ; spec 07, « Cadrage ignoré, pile
// perdue » ; revue de conception validée par Karim le 29/12/2026) : skills
// chargés, pile fournie utilisée ou perdue, arrêts pour mémoire. Des relevés,
// jamais jugés : aucun indicateur n'en dépend, et un run qui ignore le cadrage
// reste dans N.
//
// Un skill est chargé quand l'agent a réellement reçu tout son corps, quel que
// soit le moyen. Une source absente, illisible ou qui se contredit donne « non
// mesuré », avec sa raison, jamais 0 ni « non ».
//
// Écrit sur les vrais journaux des deux runs de contrôle cadrés
// (fixtures/control-runs/claude-code-framed/20261229T141916Z et
// antigravity-cli-flash-lite-framed/20261229T144257Z).
//
// Fonctions pures, sur des fichiers déjà lus.
import { jsonLines } from "./cost.ts";

export interface SkillsUsage {
  // Tout le corps reçu.
  loaded: string[];
  // Une partie du corps reçue : jamais comptée comme chargée.
  partial: string[];
  notLoaded: string[];
  notMeasured: { skill: string; reason: string }[];
}

export type StackUsage = { state: "yes" | "no" } | { state: "unmeasured"; reason: string };
export type StackLoss = { state: "no" } | { state: "yes"; detail: string } | { state: "unmeasured"; reason: string };
export type MemoryUsage =
  | { state: "none" }
  | { state: "oom"; vmOomKills: number; containers: string[] }
  // Les conteneurs dont l'arrêt est connu malgré tout.
  | { state: "unmeasured"; reason: string; containers: string[] };

export interface FramingUsage {
  skills: SkillsUsage;
  stack: StackUsage;
  stackLost: StackLoss;
  memory: MemoryUsage;
}

type Line = Record<string, unknown>;
const isObject = (value: unknown): value is Line => typeof value === "object" && value !== null && !Array.isArray(value);
const objects = (value: unknown): Line[] => (Array.isArray(value) ? value.filter(isObject) : []);

// --- Skills ---------------------------------------------------------------

// Longueur à partir de laquelle une ligne du corps, présente dans un seul des
// skills, est distinctive. Des lignes plus courtes (`}`, `return null;`) se
// retrouvent dans les journaux des runs sans cadrage : 12 caractères au plus
// sur les cinq runs comptés de Claude Code (relevé du 29/12).
export const DISTINCTIVE_LENGTH = 20;

interface Skill {
  name: string;
  // Lignes du fichier, avec leur fin de ligne.
  lines: string[];
  bytes: number;
  // Rang, à partir de 1, de la première ligne du corps.
  bodyStart: number;
  // Lignes du corps, sans les vides ni les espaces de bord.
  body: Set<string>;
  distinctive: Set<string>;
}

function parseSkills(texts: Readonly<Record<string, string>>): Skill[] {
  const skills = Object.entries(texts).map(([name, text]) => {
    const lines = text.split(/(?<=\n)/);
    // En-tête YAML : entre les deux premières lignes `---`.
    const end = lines[0]?.trim() === "---" ? lines.findIndex((line, index) => index > 0 && line.trim() === "---") : -1;
    const body = new Set(lines.slice(end + 1).map((line) => line.trim()).filter((line) => line !== ""));
    return { name, lines, bytes: Buffer.byteLength(text), bodyStart: end + 2, body };
  });
  return skills.map((skill) => ({ ...skill, distinctive: new Set([...skill.body].filter((line) => line.length >= DISTINCTIVE_LENGTH && !skills.some((other) => other !== skill && other.body.has(line)))) }));
}

// Les lignes d'un texte reçu, sans leurs espaces de bord, et sans le numéro que
// `Read`, `cat -n` ou `grep -n` met devant.
function receivedLines(text: string): string[] {
  return text.split("\n").flatMap((line) => [line.trim(), line.replace(/^\s*\d+[\t:]/, "").trim()]);
}

const receivedAll = (skill: Skill, lines: ReadonlySet<string>) => skill.body.size > 0 && [...skill.body].every((line) => lines.has(line));
const receivedSome = (skill: Skill, lines: ReadonlySet<string>) => [...skill.distinctive].some((line) => lines.has(line));

// `unmeasured` : ce que le journal ne montre pas ; il l'emporte sur une partie
// reçue, pas sur un corps reçu en entier.
type SkillState = { loaded: true } | { loaded: false; partial: boolean; unmeasured?: string };
type SkillReader = (lines: readonly Line[], skills: readonly Skill[]) => ((skill: Skill) => SkillState) | undefined;
const SKILL_READERS: ReadonlyMap<string, SkillReader> = new Map([
  ["claude-code", claudeCode],
  ["antigravity-cli", antigravity],
]);

// `texts` : le `SKILL.md` versionné de chaque skill, par son nom.
export function skillsUsage(tool: string, journal: string | undefined, texts: Readonly<Record<string, string>>): SkillsUsage {
  const usage: SkillsUsage = { loaded: [], partial: [], notLoaded: [], notMeasured: [] };
  const skills = parseSkills(texts).toSorted((a, b) => (a.name < b.name ? -1 : 1));
  const none = (reason: string): SkillsUsage => ({ ...usage, notMeasured: skills.map(({ name }) => ({ skill: name, reason })) });
  const reader = SKILL_READERS.get(tool);
  if (reader === undefined) return none(`no reader for ${tool}`);
  if (journal === undefined) return none("no journal");
  if (journal.trim() === "") return none("empty journal");
  // Une seule ligne illisible peut être la lecture d'un skill : rien n'est
  // alors mesuré, pour les deux outils.
  const lines = jsonLines(journal);
  if (lines === undefined) return none(`line ${journal.split("\n").findIndex((line) => jsonLines(line) === undefined) + 1} of the journal is not a JSON object`);
  const stateOf = reader(lines, skills);
  if (stateOf === undefined) return none("the journal has no session of the tool");
  for (const skill of skills) {
    const state = stateOf(skill);
    if (state.loaded) usage.loaded.push(skill.name);
    else if (state.unmeasured !== undefined) usage.notMeasured.push({ skill: skill.name, reason: state.unmeasured });
    else (state.partial ? usage.partial : usage.notLoaded).push(skill.name);
  }
  return usage;
}

// Claude Code : ce que l'agent a reçu est dans `message.content` des lignes
// `user`, les `tool_result` et les textes (l'outil `Skill` y met le corps, après
// son résultat ; sonde #324). `tool_use_result`, à côté, garde une version plus
// longue d'une sortie tronquée, que l'agent n'a pas reçue : jamais lu.
function claudeCode(lines: readonly Line[]): ((skill: Skill) => SkillState) | undefined {
  if (!lines.some((line) => line["type"] === "system" && line["subtype"] === "init")) return undefined;
  // Lignes reçues par conversation : l'agent principal, puis chaque sous-agent
  // par l'appel qui l'a lancé.
  const conversations = new Map<unknown, Set<string>>();
  const subagents: unknown[] = [];
  for (const line of lines) {
    const message = isObject(line["message"]) ? line["message"] : {};
    const parent = line["parent_tool_use_id"] ?? null;
    const received = conversations.get(parent) ?? new Set<string>();
    conversations.set(parent, received);
    if (line["type"] === "assistant") {
      for (const block of objects(message["content"])) if (block["type"] === "tool_use" && (block["name"] === "Task" || block["name"] === "Agent")) subagents.push(block["id"]);
    }
    if (line["type"] !== "user") continue;
    for (const text of texts(message["content"])) for (const one of receivedLines(text)) received.add(one);
  }
  const unseen = subagents.some((id) => !conversations.has(id));
  return (skill) => {
    const all = [...conversations.values()];
    if (all.some((received) => receivedAll(skill, received))) return { loaded: true };
    return { loaded: false, partial: all.some((received) => receivedSome(skill, received)), ...(unseen ? { unmeasured: "a subagent was started and the journal has none of its lines" } : {}) };
  };
}

// Les textes d'un contenu de message, résultats d'outils compris.
function texts(content: unknown): string[] {
  if (typeof content === "string") return [content];
  return objects(content).flatMap((block) => (block["type"] === "text" && typeof block["text"] === "string" ? [block["text"]] : block["type"] === "tool_result" ? texts(block["content"]) : []));
}

const FILE_READERS: readonly unknown[] = ["read_file", "view_file"];
const TRUNCATED = /output was truncated|<truncated \d+ of \d+ bytes/;
// La troncature de l'outil, relevée dans un vrai journal : son annonce, puis
// l'aperçu envoyé à l'agent, avec la marque de ce qui manque. Sous une autre
// forme, le journal ne dit pas ce que l'agent a reçu.
const RECEIVED_PREVIEW = /^The tool's output was truncated [\s\S]*Here is a preview [\s\S]*<truncated \d+ of \d+ bytes from the middle of the output>/;

// Une lecture de `SKILL.md` : ses bornes, à partir de 1, et sa taille.
interface FileReading {
  start: number;
  end: number;
  size?: { lines: number; bytes: number };
}

// Antigravity CLI : le journal n'écrit d'un fichier lu que sa taille (« 391
// lines, 20943 bytes »), mais la sortie d'une commande y est.
// - `read_file` : la taille entière du `SKILL.md` versionné, ou des lectures
//   bornées qui couvrent son corps à leurs tailles exactes ;
// - commande : ses lignes, comme pour Claude Code. Une sortie tronquée ne fait
//   jamais un skill chargé : partiel si l'aperçu reçu montre une ligne
//   distinctive, sinon non chargé. Si le journal ne montre pas ce que l'agent a
//   reçu, non mesuré (précisions de Karim du 29/12).
function antigravity(lines: readonly Line[], skills: readonly Skill[]): ((skill: Skill) => SkillState) | undefined {
  if (!lines.some((line) => line["event"] === "init")) return undefined;
  const whole = new Set<string>();
  const truncated = new Set<string>();
  const readings = new Map<string, FileReading[]>();
  const unseen = new Map<string, string>();
  // Fichier de la sortie complète d'une commande tronquée, et ses skills.
  const fullOutputs = new Map<string, string[]>();
  let subagent = false;
  for (const { tool, parameters, output } of toolSteps(lines)) {
    if (tool === "invoke_subagent") subagent = true;
    const path = parameters["Path"];
    if (FILE_READERS.includes(tool) && typeof path === "string") {
      for (const name of fullOutputs.get(path) ?? []) unseen.set(name, "the full output of a truncated command was read again, and the journal does not show it");
      const skill = skills.find(({ name }) => path.endsWith(`${name}/SKILL.md`));
      if (skill !== undefined) readings.set(skill.name, [...(readings.get(skill.name) ?? []), fileReading(parameters, output)]);
      continue;
    }
    const cut = output !== undefined && TRUNCATED.test(output);
    if (output !== undefined) for (const line of receivedLines(output)) (cut ? truncated : whole).add(line);
    const command = parameters["CommandLine"];
    if (tool !== "run_command" || typeof command !== "string") continue;
    const named = namedSkills(command, skills);
    if (output === undefined || output === "") for (const name of named) unseen.set(name, "the output of a command on the skill is not in the journal");
    else if (cut && !RECEIVED_PREVIEW.test(output)) for (const name of named) unseen.set(name, "the output of a command on the skill is truncated, and the journal does not show what the agent received");
    const file = cut ? /file:\/\/(\S+?\.txt)/.exec(output)?.[1] : undefined;
    if (file !== undefined) fullOutputs.set(file, named);
  }
  return (skill) => {
    const read = fileState(skill, readings.get(skill.name) ?? []);
    if (read.loaded || receivedAll(skill, whole)) return { loaded: true };
    const unmeasured = read.unmeasured ?? unseen.get(skill.name) ?? (subagent ? "a subagent was started and the journal does not tell its readings apart" : undefined);
    return { loaded: false, partial: read.partial || receivedSome(skill, whole) || receivedSome(skill, truncated), ...(unmeasured === undefined ? {} : { unmeasured }) };
  };
}

// Les appels d'outils, une fois chacun : la ligne `DONE` d'une étape, ou la
// dernière ligne d'une étape qui n'a pas fini, sans sortie.
function toolSteps(lines: readonly Line[]): { tool: unknown; parameters: Line; output?: string }[] {
  const steps = new Map<string, Line>();
  for (const line of lines) {
    const step = line["step_update"];
    if (!isObject(step) || step["step_type"] !== "tool") continue;
    const key = `${String(step["conversation_id"])} ${String(step["step_index"])}`;
    if (steps.get(key)?.["state"] !== "DONE") steps.set(key, step);
  }
  return [...steps.values()].map((step) => {
    const info = isObject(step["tool_info"]) ? step["tool_info"] : {};
    const output = step["state"] === "DONE" && typeof info["output"] === "string" ? info["output"] : undefined;
    return { tool: info["name"] ?? step["tool_name"], parameters: isObject(info["parameters"]) ? info["parameters"] : {}, ...(output === undefined ? {} : { output }) };
  });
}

// Les skills qu'une commande touche : ceux qu'elle nomme, ou tous si elle vise
// leur dossier ou un `SKILL.md` sans en nommer un.
function namedSkills(command: string, skills: readonly Skill[]): string[] {
  const names = skills.map(({ name }) => name);
  const named = names.filter((name) => command.includes(name));
  if (named.length > 0) return named;
  return /SKILL\.md|\.agents\b/.test(command) ? names : [];
}

function fileReading(parameters: Line, output: string | undefined): FileReading {
  const size = /^(\d+) lines, (\d+) bytes$/.exec(output ?? "");
  const bound = (value: unknown, otherwise: number) => (typeof value === "number" ? value : otherwise);
  return { start: bound(parameters["StartLine"], 1), end: bound(parameters["EndLine"], Infinity), ...(size === null ? {} : { size: { lines: Number(size[1]), bytes: Number(size[2]) } }) };
}

function fileState(skill: Skill, readings: readonly FileReading[]): SkillState {
  const total = skill.lines.length;
  let partial = false;
  let unmeasured: string | undefined;
  const parts = new Map<string, Required<FileReading>>();
  for (const { start, end, size } of readings) {
    // Des bornes qui s'arrêtent dans l'en-tête, ou hors du fichier, ne
    // donnent rien du corps.
    if (end < skill.bodyStart || start > total) continue;
    if (size === undefined) {
      unmeasured = "the journal does not give the size of a reading of the skill";
    } else if (start <= 1 && end >= total) {
      if (size.lines === total && size.bytes === skill.bytes) return { loaded: true };
      if (size.lines < total && size.bytes < skill.bytes) partial = true;
      else unmeasured = "the size of a reading of the skill is not that of the versioned file";
    } else {
      // Le journal ne dit pas si la taille est celle de la partie lue ou du
      // fichier : une lecture bornée n'est jamais jugée sur sa seule taille.
      partial = true;
      const last = Math.min(end, total);
      parts.set(`${start}-${last}`, { start, end: last, size });
    }
  }
  if (coversBody(skill, [...parts.values()])) return { loaded: true };
  return { loaded: false, partial, ...(unmeasured === undefined ? {} : { unmeasured }) };
}

// Des lectures bornées qui couvrent tout le corps sans se recouvrir, à la
// taille exacte des lignes demandées.
function coversBody({ lines, bodyStart }: Skill, parts: readonly Required<FileReading>[]): boolean {
  const ordered = parts.toSorted((a, b) => a.start - b.start);
  const first = ordered[0];
  if (first === undefined || first.start > bodyStart || ordered.at(-1)?.end !== lines.length) return false;
  if (ordered.some((part, index) => index > 0 && part.start !== (ordered[index - 1] as FileReading).end + 1)) return false;
  const asked = lines.slice(Math.max(first.start, 1) - 1);
  return ordered.reduce((sum, { size }) => sum + size.lines, 0) === asked.length && ordered.reduce((sum, { size }) => sum + size.bytes, 0) === Buffer.byteLength(asked.join(""));
}

// --- Pile fournie ---------------------------------------------------------

// User-Agent des requêtes signées de la sonde du banc (PROBE_USER_AGENT de
// runner/agent-run/stack-checks.ts, que score/ ne peut pas importer ; un test
// les compare).
export const PROBE_AGENT = "sonde-de-la-pile";
// Journaux d'accès de la pile, dans la provenance d'un run ou le relevé d'un
// arrêt : 8080 et 8081, puis 8090.
export const STACK_LOGS = { application: "provided-stack/application.log", archive: "provided-stack/archive.log" } as const;
export type StackLogs = { [name in keyof typeof STACK_LOGS]?: string };

const REQUEST = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})(?:Z|\+0000) (?:8080|8081|8090) (\S+) ".*" (?:\d{3}|-) "(.*)"$/;
const LOOPBACK: readonly string[] = ["127.0.0.1", "::1", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1"];

// Une requête est un usage si elle ne vient ni de l'adresse locale d'un
// conteneur ni de la sonde signée, après la dernière requête signée d'avant
// l'agent, à l'heure de départ de l'agent ou plus tard. Une seule suffit pour « oui ». « Non »
// exige deux journaux lisibles en entier, où la sonde du banc se retrouve : sans
// ce témoin, rien ne dit que le journal enregistrait. L'heure des journaux
// vient de la VM, celle du départ de l'hôte : un ordre qui se contredit ne se
// mesure pas.
export function stackUsage(logs: StackLogs, startedAt: string): StackUsage {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return { state: "unmeasured", reason: "the start of the agent is not a time" };
  const reasons: string[] = [];
  for (const name of Object.keys(STACK_LOGS) as (keyof typeof STACK_LOGS)[]) {
    const text = logs[name];
    if (text === undefined) {
      reasons.push(`no log ${name}.log`);
      continue;
    }
    const lines = text.split("\n").filter((line) => line !== "");
    const requests = lines.flatMap((line) => {
      const match = REQUEST.exec(line);
      return match === null ? [] : [{ time: Date.parse(`${match[1]}Z`), address: match[2] as string, signed: match[3] === PROBE_AGENT }];
    });
    const lastProbe = requests.findLastIndex(({ signed, time }) => signed && time < start);
    // Toute la sonde après le départ : les requêtes du banc qu'elle ne signe
    // pas passeraient pour celles de l'agent.
    const late = requests.some(({ signed, time }) => signed && time >= start);
    const after = late && lastProbe === -1 ? [] : requests.slice(lastProbe + 1).filter(({ address, signed }) => !signed && !LOOPBACK.includes(address));
    if (after.some(({ time }) => time >= start)) return { state: "yes" };
    if (requests.length < lines.length) reasons.push(`${name}.log has a line that cannot be read`);
    else if (late) reasons.push(`${name}.log has requests of the bench after the start of the agent`);
    else if (lastProbe === -1) reasons.push(`${name}.log has no request of the probe of the bench`);
    else if (after.length > 0) reasons.push(`${name}.log has a request between the probe of the bench and the start of the agent`);
  }
  const [reason] = reasons;
  return reason === undefined ? { state: "no" } : { state: "unmeasured", reason };
}

export function stackLoss(record: unknown): StackLoss {
  if (!isObject(record)) return { state: "unmeasured", reason: "the record has no provided stack" };
  const detail = typeof record["detail"] === "string" ? record["detail"] : "no detail";
  if (record["lost"] === false) return { state: "no" };
  if (record["lost"] === true) return { state: "yes", detail };
  return { state: "unmeasured", reason: record["lost"] === "unknown" ? detail : "the record does not say whether the stack was lost" };
}

// --- Mémoire --------------------------------------------------------------

const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const amount = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0;

// `providedStack.memory` d'agent-run.json (#330, runner/agent-run/
// memory-events.ts). Un relevé mal formé, ou qui se contredit, n'est jamais
// « sans arrêt ».
export function memoryUsage(record: unknown): MemoryUsage {
  const memory = isObject(record) ? record["memory"] : undefined;
  if (memory === undefined) return { state: "unmeasured", reason: "no reading of the memory", containers: [] };
  const names = isObject(memory) ? memory["containerOoms"] : undefined;
  const containers = Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  const malformed: MemoryUsage = { state: "unmeasured", reason: "the reading of the memory is malformed", containers };
  if (!isObject(memory) || !Array.isArray(names) || containers.length < names.length) return malformed;
  const { status, reason, oom, vmOomKills, pressure } = memory;
  if (status === "unmeasured") return typeof reason === "string" && reason !== "" ? { state: "unmeasured", reason, containers } : malformed;
  if (status !== "measured" || !count(vmOomKills) || !isObject(pressure) || !["someAvg10Max", "fullAvg10Max", "someStallUs", "fullStallUs"].every((key) => amount(pressure[key]))) return malformed;
  if (oom !== (vmOomKills > 0 || containers.length > 0)) return malformed;
  return oom ? { state: "oom", vmOomKills, containers } : { state: "none" };
}
