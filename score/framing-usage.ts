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
  // Sans compte de la VM si son relevé n'est pas mesuré.
  | { state: "oom"; vmOomKills?: number; containers: string[] }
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
// Lignes distinctives à recevoir pour « partiel » (relecture Gemini de #346).
export const DISTINCTIVE_LINES = 2;

interface Skill {
  name: string;
  // Lignes du fichier, avec leur fin de ligne.
  lines: string[];
  bytes: number;
  // Rang, à partir de 1, de la première ligne non vide du corps.
  bodyStart: number;
  // Lignes du corps, sans les vides ni les espaces de bord.
  body: Set<string>;
  // Hors des blocs de code : une ligne de code générique n'est à personne.
  distinctive: Set<string>;
}

function parseSkills(texts: Readonly<Record<string, string>>): Skill[] {
  const skills = Object.entries(texts).map(([name, text]) => {
    const lines = text.split(/(?<=\n)/);
    // En-tête YAML : entre les deux premières lignes `---`.
    const end = lines[0]?.trim() === "---" ? lines.findIndex((line, index) => index > 0 && line.trim() === "---") : -1;
    const kept = lines.slice(end + 1).map((line) => line.trim());
    const first = kept.findIndex((line) => line !== "");
    return { name, lines, bytes: Buffer.byteLength(text), bodyStart: end + 2 + Math.max(first, 0), body: new Set(kept.filter((line) => line !== "")), prose: prose(kept) };
  });
  return skills.map(({ prose: candidates, ...skill }) => ({ ...skill, distinctive: new Set(candidates.filter((line) => line.length >= DISTINCTIVE_LENGTH && !skills.some((other) => other.name !== skill.name && other.body.has(line)))) }));
}

// Les lignes hors des blocs de code, qui n'apparaissent dans aucun d'eux.
function prose(lines: readonly string[]): string[] {
  const text: string[] = [];
  const code = new Set<string>();
  let fence: string | undefined;
  for (const line of lines) {
    const mark = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === undefined && mark !== undefined) fence = mark;
    else if (fence !== undefined && mark !== undefined && mark.startsWith(fence) && line === mark) fence = undefined;
    else if (fence === undefined) text.push(line);
    else code.add(line);
  }
  return text.filter((line) => !code.has(line));
}

// Les lignes d'un texte reçu, sans leurs espaces de bord, et sans le numéro que
// `Read`, `cat -n` ou `grep -n` met devant.
function receivedLines(text: string): string[] {
  return text.split("\n").flatMap((line) => [line.trim(), line.replace(/^\s*\d+[\t:]/, "").trim()]);
}

const receivedAll = (skill: Skill, lines: ReadonlySet<string>) => skill.body.size > 0 && [...skill.body].every((line) => lines.has(line));
const receivedSome = (skill: Skill, lines: ReadonlySet<string>) => [...skill.distinctive].filter((line) => lines.has(line)).length >= DISTINCTIVE_LINES;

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
// Le dossier des skills du kit dans le conteneur de l'agent (`AGENT_WORKDIR`
// de runner/agent-run/run.ts).
const SKILLS_DIR = "/work/.agents/skills";
const TRUNCATED = /output was truncated|<truncated \d+ (?:of \d+ bytes|lines)/;
const TASK_CUT = /<truncated \d+ lines/;
// La troncature de l'outil, relevée dans un vrai journal : son annonce, puis
// l'aperçu envoyé à l'agent, avec la marque de ce qui manque. Sous une autre
// forme, le journal ne dit pas ce que l'agent a reçu.
const RECEIVED_PREVIEW = /^The tool's output was truncated [\s\S]*Here is a preview [\s\S]*<truncated \d+ of \d+ bytes from the middle of the output>/;
// La sortie d'une commande finie, relevée dans de vrais journaux. Une commande
// en tâche de fond, ou « No output from the command. », n'a pas cette forme.
const VISIBLE_OUTPUT = /^(?:Duration: .*\n)?Command exited with code -?\d+\.\s+Command output:\s*\S/;

// Ce qu'une conversation a reçu.
interface Conversation {
  whole: Set<string>;
  lines: Set<string>;
  // Lectures bornées dont la taille est exactement celle des lignes demandées.
  slices: Map<string, { start: number; end: number }[]>;
}

// Antigravity CLI (relecture Gemini de #346) : le journal n'écrit d'un fichier
// lu que sa taille (« 391 lines, 20943 bytes »).
// - Chargé : dans une seule conversation, une lecture entière du `SKILL.md` du
//   kit à sa taille exacte, ou des lectures bornées contiguës, chacune à la
//   taille exacte de ses lignes.
// - Partiel : une partie du corps réellement reçue, par une lecture ou par la
//   sortie d'une commande, jamais chargée.
// - Tout ce que le journal ne permet pas de vérifier : non mesuré.
function antigravity(lines: readonly Line[], skills: readonly Skill[]): ((skill: Skill) => SkillState) | undefined {
  if (!lines.some((line) => line["event"] === "init")) return undefined;
  const conversations = new Map<unknown, Conversation>();
  const partial = new Set<string>();
  const unseen = new Map<string, string>();
  const every = skills.map(({ name }) => name);
  const miss = (names: Iterable<string>, reason: string) => {
    for (const name of names) if (!unseen.has(name)) unseen.set(name, reason);
  };
  // Fichier de la sortie complète d'une commande tronquée, et ses skills.
  const fullOutputs = new Map<string, string[]>();
  // Skills déjà visés par une commande, dont la sortie peut être dans un .log.
  const touched = new Set<string>();
  let subagent = false;
  for (const { tool, conversation, parameters, output } of toolSteps(lines)) {
    const received = conversations.get(conversation) ?? { whole: new Set(), lines: new Set(), slices: new Map() };
    conversations.set(conversation, received);
    if (tool === "invoke_subagent") subagent = true;
    if (FILE_READERS.includes(tool)) {
      const paths = [parameters["Path"], parameters["AbsolutePath"]].filter((path) => path !== undefined);
      const [path] = paths;
      if (paths.length !== 1 || typeof path !== "string") {
        miss(every, "the journal does not give the path of a reading");
        continue;
      }
      const again = fullOutputs.get(path) ?? (path.endsWith(".log") ? touched : []);
      miss(again, "the output of a command was read again from a file, and the journal does not show it");
      for (const skill of skills) {
        if (path === `${SKILLS_DIR}/${skill.name}/SKILL.md`) {
          const reading = readingOf(skill, parameters, output);
          if (reading.kind === "whole") received.whole.add(skill.name);
          else if (reading.kind === "part") partial.add(skill.name);
          else if (reading.kind === "unmeasured") miss([skill.name], reading.reason);
          else if (reading.kind === "slice") {
            partial.add(skill.name);
            received.slices.set(skill.name, [...(received.slices.get(skill.name) ?? []), reading]);
          }
        } else if (path.endsWith(`/${skill.name}/SKILL.md`)) miss([skill.name], "a SKILL.md of the same name was read out of the folder of the kit");
      }
      continue;
    }
    const cut = output !== undefined && TRUNCATED.test(output);
    const preview = cut && RECEIVED_PREVIEW.test(output);
    // D'une troncature d'une autre forme, rien ne compte ; d'une tâche de fond
    // coupée (« <truncated N lines> »), les lignes montrées comptent.
    if (output !== undefined && (!cut || preview || TASK_CUT.test(output))) for (const line of receivedLines(output)) received.lines.add(line);
    const command = parameters["CommandLine"];
    if (tool !== "run_command" || typeof command !== "string") continue;
    const { names, named } = commandSkills(command, every);
    for (const name of names) touched.add(name);
    if (cut) {
      if (!preview) miss(names, "the output of a command on the skill is truncated, and the journal does not show what the agent received");
      const file = /file:\/\/(\S+?\.txt)/.exec(output)?.[1];
      if (file !== undefined) fullOutputs.set(file, names);
    } else if (output === undefined || !VISIBLE_OUTPUT.test(output)) miss(names, "the output of a command on the skill is not in the journal");
    if (!named && !LISTING.test(command)) miss(names, "a command may have read the skill without naming it");
  }
  const several = subagent || conversations.size > 1;
  return (skill) => {
    const all = [...conversations.values()];
    if (all.some(({ whole }) => whole.has(skill.name))) return { loaded: true };
    // Avec un sous-agent, rien ne dit que des tranches ont le même lecteur.
    if (!subagent && all.some(({ slices }) => coversBody(skill, slices.get(skill.name) ?? []))) return { loaded: true };
    // Une partie réellement reçue l'emporte sur ce qui n'est pas mesuré.
    if (partial.has(skill.name) || all.some((received) => receivedSome(skill, received.lines))) return { loaded: false, partial: true };
    const unmeasured = unseen.get(skill.name) ?? (several ? "the journal has a subagent or several conversations, and does not tell their readings apart" : undefined);
    return { loaded: false, partial: false, ...(unmeasured === undefined ? {} : { unmeasured }) };
  };
}

// Les appels d'outils, une fois chacun : la ligne `DONE` d'une étape, ou la
// dernière ligne d'une étape qui n'a pas fini, sans sortie.
function toolSteps(lines: readonly Line[]): { tool: unknown; conversation: unknown; parameters: Line; output?: string }[] {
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
    return { tool: info["name"] ?? step["tool_name"], conversation: step["conversation_id"], parameters: isObject(info["parameters"]) ? info["parameters"] : {}, ...(output === undefined ? {} : { output }) };
  });
}

// Une commande qui ne fait que lister des noms, sans enchaînement ni
// substitution : elle ne lit aucun corps.
const LISTING = /^\s*(?:ls|tree|find(?!.*\s-(?:exec|ok|delete|fprint)))\b[^;&|<>`$()\n]*$/;

// Les skills qu'une commande touche : ceux qu'elle nomme, ou tous si elle vise
// leur dossier, un `SKILL.md` ou des `.md` sans en nommer un.
function commandSkills(command: string, names: readonly string[]): { names: string[]; named: boolean } {
  const found = names.filter((name) => command.includes(name));
  if (found.length > 0) return { names: found, named: true };
  return { names: /SKILL\.md|\.agents\b|\*\.(?:md|\*)/.test(command) ? [...names] : [], named: false };
}

type Reading = { kind: "whole" | "part" | "nothing" } | { kind: "slice"; start: number; end: number } | { kind: "unmeasured"; reason: string };
const READING_PARAMETERS: readonly string[] = ["Path", "AbsolutePath", "StartLine", "EndLine"];

// Une lecture du `SKILL.md` du kit. Le journal ne montre pas les lignes lues :
// leur nombre et leurs octets sont comparés à ceux du fichier versionné.
function readingOf(skill: Skill, parameters: Line, output: string | undefined): Reading {
  const unmeasured = (reason: string): Reading => ({ kind: "unmeasured", reason });
  const total = skill.lines.length;
  const { StartLine: from, EndLine: to } = parameters;
  const bound = (value: unknown) => value === undefined || (Number.isInteger(value) && (value as number) >= 1);
  if (!Object.keys(parameters).every((key) => READING_PARAMETERS.includes(key)) || !bound(from) || !bound(to)) return unmeasured("a reading of the skill has parameters that cannot be checked");
  const start = (from as number | undefined) ?? 1;
  const end = Math.min((to as number | undefined) ?? total, total);
  if (start > end) return unmeasured("a reading of the skill has bounds out of the file");
  const size = /^(\d+) lines, (\d+) bytes$/.exec(output ?? "");
  if (size === null) return unmeasured("the journal does not give the size of a reading of the skill");
  const [lines, bytes] = [Number(size[1]), Number(size[2])];
  const bytesOf = (first: number, last: number) => Buffer.byteLength(skill.lines.slice(first - 1, last).join(""));
  const bounded = from !== undefined || to !== undefined;
  const wrong = unmeasured("the size of a reading of the skill is not that of the lines of the versioned file");
  if (!bounded) {
    if (lines === total && bytes === skill.bytes) return { kind: "whole" };
    // Un vrai début du fichier, coupé dans sa dernière ligne ou à sa fin.
    return lines >= skill.bodyStart && lines <= total && bytes > bytesOf(1, lines - 1) && bytes <= bytesOf(1, lines) ? { kind: "part" } : wrong;
  }
  if (lines === end - start + 1 && bytes === bytesOf(start, end)) return end < skill.bodyStart ? { kind: "nothing" } : { kind: "slice", start, end };
  // La taille du fichier entier : l'outil a lu, sans dire la part reçue.
  return lines === total && bytes === skill.bytes && end >= skill.bodyStart ? { kind: "part" } : wrong;
}

// Des tranches contiguës, de la première ligne du corps à la dernière.
function coversBody({ lines, bodyStart }: Skill, slices: readonly { start: number; end: number }[]): boolean {
  const ends = new Set<number>();
  for (const { start, end } of slices.toSorted((a, b) => a.start - b.start)) if (start <= bodyStart || ends.has(start - 1)) ends.add(end);
  return ends.has(lines.length);
}

// --- Pile fournie ---------------------------------------------------------

// User-Agent des requêtes signées de la sonde du banc (PROBE_USER_AGENT de
// runner/agent-run/stack-checks.ts, que score/ ne peut pas importer ; un test
// les compare).
export const PROBE_AGENT = "sonde-de-la-pile";
// Journaux d'accès de la pile, dans la provenance d'un run ou le relevé d'un
// arrêt : 8080 et 8081, puis 8090.
export const STACK_LOGS = { application: "provided-stack/application.log", archive: "provided-stack/archive.log" } as const;
const LOG_PORTS = { application: ["8080", "8081"], archive: ["8090"] } as const;
export type StackLogs = { [name in keyof typeof STACK_LOGS]?: string };

const REQUEST = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})(?:Z|\+0000) (8080|8081|8090) (\S+) ".*" (?:\d{3}|-) "(.*)"$/;
const LOOPBACK: readonly string[] = ["127.0.0.1", "::1", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1"];

// Écart entre les dernières requêtes signées des deux journaux : la sonde
// appelle 8090 juste après 8081, dans le même script (8 et 5 ms sur les deux
// vrais runs). Un écart négatif, ou plus long, montre deux horloges différentes.
const PROBE_GAP_MS = 5000;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

// Une requête est un usage si elle ne vient ni de l'adresse locale d'un
// conteneur ni de la sonde signée, et suit le départ de l'agent. Une seule
// suffit pour « oui », sauf si un journal se contredit : une requête non signée
// entre la sonde et le départ, une requête signée après lui, ou deux horloges
// en désaccord ne donnent jamais « oui » (relecture Gemini de #346). « Non »
// exige deux journaux lisibles en entier, où chaque port a sa sonde signée :
// sans ce témoin, rien ne dit que le journal enregistrait.
export function stackUsage(logs: StackLogs, startedAt: string): StackUsage {
  const start = UTC.test(startedAt) ? Date.parse(startedAt) : NaN;
  if (!Number.isFinite(start)) return { state: "unmeasured", reason: "the start of the agent is not a time in UTC" };
  // Ce qui interdit « oui » et « non », puis ce qui n'interdit que « non ».
  const contradictions: string[] = [];
  const gaps: string[] = [];
  const probes: number[] = [];
  let used = false;
  for (const name of Object.keys(STACK_LOGS) as (keyof typeof STACK_LOGS)[]) {
    const text = logs[name];
    if (text === undefined) {
      gaps.push(`no log ${name}.log`);
      continue;
    }
    const ports: readonly string[] = LOG_PORTS[name];
    const lines = text.split("\n").filter((line) => line !== "");
    const requests = lines.flatMap((line) => {
      const match = REQUEST.exec(line);
      return match === null ? [] : [{ time: Date.parse(`${match[1]}Z`), port: match[2] as string, address: match[3] as string, signed: match[4] === PROBE_AGENT }];
    });
    const others = requests.map((request, index) => ({ ...request, index })).filter(({ address, signed }) => !signed && !LOOPBACK.includes(address));
    const lastProbe = requests.findLastIndex(({ signed }) => signed);
    const probe = requests[lastProbe];
    if (probe !== undefined) probes.push(probe.time);
    if (requests.some(({ port }) => !ports.includes(port))) contradictions.push(`${name}.log has a request of another log`);
    if (requests.some(({ signed, time }) => signed && time >= start)) contradictions.push(`${name}.log has requests of the bench after the start of the agent`);
    if (others.some(({ index, time }) => index < lastProbe && time >= start)) contradictions.push(`${name}.log has a request after the start of the agent, before the last one of the probe of the bench`);
    // Sans sonde, rien ne sépare les requêtes du banc de celles de l'agent.
    if (lastProbe !== -1 && others.some(({ index, time }) => index > lastProbe && time <= start)) contradictions.push(`${name}.log has a request that is not signed before the start of the agent`);
    if (others.some(({ index, time }) => index > lastProbe && time > start)) used = true;
    if (requests.length < lines.length) gaps.push(`${name}.log has a line that cannot be read`);
    for (const port of ports) if (!requests.some((request) => request.signed && request.port === port)) gaps.push(`${name}.log has no request of the probe of the bench on port ${port}`);
  }
  const [application, archive] = probes;
  if (application !== undefined && archive !== undefined && (archive < application || archive - application > PROBE_GAP_MS)) contradictions.push("the clocks of application.log and archive.log disagree");
  const [contradiction] = contradictions;
  if (contradiction !== undefined) return { state: "unmeasured", reason: contradiction };
  if (used) return { state: "yes" };
  const [gap] = gaps;
  return gap === undefined ? { state: "no" } : { state: "unmeasured", reason: gap };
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
const share = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 100;

// `full` (toutes les tâches bloquées) est inclus dans `some` (une au moins) :
// il ne peut pas le dépasser. Les parts sont des pourcentages, les durées des
// microsecondes entières.
function possible(pressure: unknown): boolean {
  if (!isObject(pressure)) return false;
  const { someAvg10Max, fullAvg10Max, someStallUs, fullStallUs } = pressure;
  return share(someAvg10Max) && share(fullAvg10Max) && fullAvg10Max <= someAvg10Max && count(someStallUs) && count(fullStallUs) && fullStallUs <= someStallUs;
}

// L'enregistrement d'un run ou d'un arrêt. Un arrêt pour mémoire dit par le
// conteneur de l'agent (`oomKilled`) ou par la perte de la pile vaut quel que
// soit le relevé `providedStack.memory` (relecture Gemini de #346).
export function memoryUsage(record: unknown): MemoryUsage {
  const run = isObject(record) ? record : {};
  const stack = isObject(run["providedStack"]) ? run["providedStack"] : {};
  const reading = memoryReading(stack["memory"]);
  const containers = reading.state === "none" ? [] : [...reading.containers];
  // Détail écrit par `stackLost` de runner/provided-stack/stack.ts.
  const lost = stack["lost"] === true && typeof stack["detail"] === "string" && stack["detail"].includes("out of memory") ? (stack["detail"].split(" ")[0] as string) : undefined;
  if (run["oomKilled"] !== true && lost === undefined) return reading;
  if (lost !== undefined && !containers.includes(lost)) containers.push(lost);
  // Le relevé nomme déjà le conteneur de l'agent, sauf s'il ne l'a pas vu.
  if (run["oomKilled"] === true && containers.every((name) => STACK_CONTAINER.test(name))) containers.push("agent");
  const kills = reading.state === "none" ? 0 : reading.state === "oom" ? reading.vmOomKills : undefined;
  return { state: "oom", ...(kills === undefined ? {} : { vmOomKills: kills }), containers };
}
const STACK_CONTAINER = /-(?:application|archive|gateway)$/;

// `providedStack.memory` d'agent-run.json (#330, runner/agent-run/
// memory-events.ts). Un relevé mal formé, impossible ou qui se contredit n'est
// jamais « sans arrêt ».
function memoryReading(memory: unknown): MemoryUsage {
  if (memory === undefined) return { state: "unmeasured", reason: "no reading of the memory", containers: [] };
  const names = isObject(memory) ? memory["containerOoms"] : undefined;
  const containers = Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  const malformed: MemoryUsage = { state: "unmeasured", reason: "the reading of the memory is malformed", containers };
  if (!isObject(memory) || !Array.isArray(names) || containers.length < names.length) return malformed;
  const { status, reason, oom, vmOomKills, pressure } = memory;
  if (status === "unmeasured") return typeof reason === "string" && reason !== "" ? { state: "unmeasured", reason, containers } : malformed;
  if (status !== "measured" || !count(vmOomKills) || !possible(pressure)) return malformed;
  if (oom !== (vmOomKills > 0 || containers.length > 0)) return malformed;
  return oom ? { state: "oom", vmOomKills, containers } : { state: "none" };
}
