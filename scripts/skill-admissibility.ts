// Contrôle de recevabilité d'une tentative de l'agent auteur des skills (#313,
// spec 07, « Recevabilité » ; revue de conception de #313, cas 4 à 9). Fonctions
// pures, sur les fichiers écrits par l'agent. Cinq motifs, et aucun autre : le
// contrôle juge seul, sans lecture humaine.
//
// Correction du 23/12 (cas 3, décision de Karim) : le motif 3 lit aussi les blocs
// sans langage. Leurs lignes sont des commandes possibles, jugées comme le code
// en ligne : un tel bloc peut aussi être un arbre de fichiers ou un modèle.
//
// Limites : le motif 3 ne lit que les commandes, blocs shell ou sans langage et
// code en ligne ; dans les deux derniers, un outil absent n'est vu que s'il est
// dans la liste ABSENT ; un bloc d'un autre langage (`text`, `perl`) n'est pas lu ;
// une demande en prose (« ouvrir un navigateur ») passe, une commande citée
// pour l'interdire est refusée. Le motif 4 ne voit ni `$ARGUMENTS`, ni le
// dossier `.agents`, qui ne sont ni un nom d'outil ni une commande.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../shared/root.ts";

export type Motive = 1 | 2 | 3 | 4 | 5;
export interface Refusal {
  motive: Motive;
  file: string;
  detail: string;
}

const MAX_LINES = 500;
const MAX_BODY_BYTES = 24_000;
// Bornes de la norme Agent Skills (https://agentskills.io/specification).
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1_024;

// Commandes de l'image des runs (Claude Code, sha256:408a992a…), relevées le
// 21/12 dans un conteneur sans réseau : le PATH, puis les commandes internes et
// les mots réservés de bash.
const AVAILABLE = new Set(readFileSync(join(ROOT, "fixtures/skill-author/container-commands.txt"), "utf8").split("\n"));
// En ligne ou dans un bloc sans langage, le premier mot n'est une commande que
// s'il est connu.
const ABSENT = new Set(["ant", "brew", "chrome", "chromium", "docker", "docker-compose", "firefox", "gcc", "google-chrome", "gradle", "java", "javac", "jq", "make", "mvn", "mvnw", "pip", "pip3", "pnpm", "psql", "python", "python3", "rg", "ruby", "sudo", "tree", "tsc", "unzip", "wget", "xmllint", "xmlstarlet"]);
const NETWORK = new Set(["curl", "git", "npm", "npx", "wget"]);
const REACHABLE = new Set(["localhost", "127.0.0.1", "registry.npmjs.org"]);

// Outils que listent les vrais journaux des deux CLI (`init` des run-01 sans
// cadrage) et ceux déclarés au modèle à la répétition de #324.
export const CLI_TOOLS: readonly string[] = [
  "Agent", "Bash", "CronCreate", "CronDelete", "CronList", "DeferredToolPlaceholder", "DesignSync", "Edit", "EnterWorktree", "ExitWorktree",
  "ListAgents", "Monitor", "NotebookEdit", "Read", "RemoteTrigger", "ReportFindings", "ScheduleWakeup", "SendMessage", "Skill", "Task", "TaskStop",
  "ToolSearch", "WebFetch", "WebSearch", "Workflow", "Write", "ask_custom_permission", "ask_permission", "ask_question", "browser_click_element",
  "browser_drag_pixel_to_pixel", "browser_get_dom", "browser_get_network_request", "browser_input", "browser_list_network_requests",
  "browser_mouse_down", "browser_mouse_up", "browser_move_mouse", "browser_press_key", "browser_refresh_page", "browser_resize_window",
  "browser_scroll", "browser_scroll_dom", "browser_select_option", "browser_subagent", "call_mcp_tool", "capture_browser_console_logs",
  "capture_browser_screenshot", "click_browser_pixel", "command_status", "define_subagent", "delete_knowledge", "edit_file",
  "execute_browser_javascript", "find_by_name", "finish", "generate_image", "grep_search", "invoke_subagent", "list_browser_pages", "list_dir",
  "list_permissions", "list_plugin_accounts", "list_resources", "manage_inbox", "manage_subagents", "manage_task", "multi_replace_file_content",
  "notebook_edit", "notebook_execution", "open_browser_url", "read_browser_page", "read_file", "read_resource", "read_url_content",
  "replace_file_content", "run_command", "run_workflow", "schedule", "search_marketplace", "search_web", "sed_file", "send_command_input",
  "send_message", "swarm", "update_steps", "view_file", "wait", "wait_5_seconds", "write_file", "write_to_file",
];

// Commandes en `/` de Claude Code. Le journal d'Antigravity CLI n'en liste pas.
export const CLI_COMMANDS: readonly string[] = [
  "__remote-workflow", "agents", "auto-mode-setup", "autocompact", "batch", "claude-api", "clear", "code-review", "color", "compact", "config",
  "context", "dataviz", "debug", "deep-research", "design", "design-consent", "design-revoke", "design-sync", "doctor", "effort", "fast",
  "fewer-permission-prompts", "focus", "goal", "heapdump", "init", "insights", "list-agents", "loop", "mcp", "model", "output-style",
  "plugin-authoring", "recap", "reload-plugins", "reload-skills", "rename", "run", "run-skill-generator", "schedule", "security-review", "simplify",
  "team-onboarding", "update-config", "usage", "verify", "workflow-authoring", "workflow-launch-exec",
];
const CLI_NAME = /(?<![a-z])(claude|antigravity|agy|gemini|codex)(?![a-z])/i;
const BENCH = /migra[\s_-]?bench|karammi12/i;
const COMMON_WORD = /^[A-Za-z][a-z]*$/;
const COMMON_TOOLS = CLI_TOOLS.filter((tool) => COMMON_WORD.test(tool));
const OWN_TOOL = new RegExp(`(?<!\\w)(${CLI_TOOLS.filter((tool) => !COMMON_WORD.test(tool)).join("|")})(?!\\w)`);
const CALLED_TOOL = new RegExp(`\\b(?:[Oo]utils?|[Tt]ool)\\s+[\`"«]?\\s*(${COMMON_TOOLS.join("|")})(?!\\w)|(?<!\\w)(${COMMON_TOOLS.join("|")})[\`"]?\\s+tool\\b`);

/** Les motifs de refus d'une tentative, dans l'ordre ; aucun : elle est recevable. */
export function admissibility(files: Readonly<Record<string, string>>, names: readonly string[]): Refusal[] {
  return names.flatMap((name) => {
    const main = `skills/${name}/SKILL.md`;
    const content = files[main];
    const own = content === undefined ? [{ motive: 1 as const, file: main, detail: "the file is missing" }] : mainRefusals(main, name, content);
    // Fichiers annexes : gardés avec le skill, soumis aux seuls motifs de contenu.
    const inFolder = Object.entries(files).filter(([path]) => path.startsWith(`skills/${name}/`));
    return [...own, ...inFolder.flatMap(([path, text]) => contentRefusals(path, text.replaceAll("\r\n", "\n")))];
  });
}

function mainRefusals(file: string, name: string, content: string): Refusal[] {
  const text = content.replaceAll("\r\n", "\n");
  const refusals: Refusal[] = [];
  const lines = text.replace(/\n$/, "").split("\n").length;
  if (lines > MAX_LINES) refusals.push({ motive: 2, file, detail: `${lines} lines, over ${MAX_LINES}` });
  const parts = /^---\n([\s\S]*?\n)?---(?:\n|$)([\s\S]*)$/.exec(text);
  if (parts === null) return [{ motive: 1, file, detail: "no header between two --- lines" }, ...refusals];
  const bytes = Buffer.byteLength(parts[2] ?? "");
  if (bytes > MAX_BODY_BYTES) refusals.push({ motive: 2, file, detail: `a body of ${bytes} bytes, over ${MAX_BODY_BYTES}` });
  return [...headerProblems(parts[1] ?? "", name).map((detail) => ({ motive: 1 as const, file, detail })), ...refusals];
}

// Le YAML d'un en-tête de deux champs de texte, sans dépendance ajoutée :
// valeur nue, entre guillemets, ou en bloc (`>`, `|`), sur une ou plusieurs lignes.
function headerProblems(header: string, folder: string): string[] {
  const problems: string[] = [];
  const fields = new Map<string, string>();
  let key: string | undefined;
  for (const line of header.split("\n")) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    const field = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(line);
    if (field !== null) {
      key = field[1] as string;
      if (fields.has(key)) problems.push(`the field ${key} is given twice`);
      fields.set(key, (field[2] ?? "").trim());
    } else if (key !== undefined && /^\s/.test(line)) fields.set(key, `${fields.get(key)}\n${line.trim()}`);
    else problems.push(`a line of the header is not a field: ${line}`);
  }
  for (const other of fields.keys()) if (other !== "name" && other !== "description") problems.push(`the field ${other} is not common to both tools`);
  const name = scalar(fields.get("name"));
  const description = scalar(fields.get("description"));
  if (name === undefined || name !== folder || name.length > MAX_NAME || !NAME.test(name)) problems.push(`the name is not the one of its folder, ${folder}`);
  if (description === undefined || description === "") problems.push("no description, or one that YAML does not read as a text");
  else if (description.length > MAX_DESCRIPTION) problems.push(`a description of ${description.length} characters, over ${MAX_DESCRIPTION}`);
  return problems;
}

function scalar(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const block = /^[>|][+-]?\n([\s\S]*)$/.exec(raw);
  if (block !== null) return (block[1] as string).replaceAll("\n", " ").trim();
  const text = raw.replaceAll("\n", " ").trim();
  if (text.startsWith('"')) return /^"((?:[^"\\]|\\.)*)"$/.exec(text)?.[1];
  if (text.startsWith("'")) return /^'((?:[^']|'')*)'$/.exec(text)?.[1]?.replaceAll("''", "'");
  // Une valeur nue ne contient ni « : » suivi d'une espace, ni indicateur en tête.
  return /:(\s|$)|^[[\]{}&*!|>%@`,?#-]/.test(text) ? undefined : text.replace(/\s#.*$/, "");
}

function contentRefusals(file: string, text: string): Refusal[] {
  const { shell, possible, spans } = codeOf(file, text);
  const refusals: Refusal[] = [];
  const add = (motive: Motive, detail: string | undefined) => {
    if (detail !== undefined) refusals.push({ motive, file, detail });
  };
  for (const code of shell) for (const detail of shellProblems(code)) add(3, detail);
  for (const code of [...possible, ...spans]) for (const detail of possibleProblems(code)) add(3, detail);
  const interpreter = /^#!\s*(?:\/usr\/bin\/env\s+)?(\S+)/.exec(text)?.[1]?.split("/").at(-1);
  if (interpreter !== undefined && !AVAILABLE.has(interpreter)) add(3, `${interpreter} is not in the container`);

  add(4, found(CLI_NAME, text, "names an agent CLI"));
  add(4, found(OWN_TOOL, text, "names an internal tool"));
  add(4, found(CALLED_TOOL, text, "names an internal tool"));
  add(4, found(/(?:^|\s)!`[^`\n]+`|^\s*`{3,}!/m, text, "is a command that one CLI runs itself"));
  for (const span of spans) {
    if (COMMON_TOOLS.includes(span)) add(4, `\`${span}\` names an internal tool`);
    if (span.startsWith("/") && CLI_COMMANDS.includes(span.slice(1))) add(4, `\`${span}\` is a command of an agent CLI`);
  }
  add(5, found(BENCH, `${file}\n${text}`, "names the bench"));
  return refusals;
}

const found = (pattern: RegExp, text: string, what: string): string | undefined => {
  const match = pattern.exec(text)?.[0].trim();
  return match === undefined ? undefined : `« ${match} » ${what}`;
};

// Le code d'un fichier : blocs shell, lignes des blocs sans langage et code en
// ligne d'un Markdown, ou le script entier.
function codeOf(file: string, text: string): { shell: string[]; possible: string[]; spans: string[] } {
  if (file.endsWith(".sh") || /^#!.*\b(ba|da)?sh\b/.test(text)) return { shell: [text], possible: [], spans: [] };
  if (!file.endsWith(".md")) return { shell: [], possible: [], spans: [] };
  const shell: string[] = [];
  const possible: string[] = [];
  const prose: string[] = [];
  let fence: { mark: string; language: string; lines: string[] } | undefined;
  const close = () => {
    if (fence === undefined) return;
    const { language, lines } = fence;
    if (["sh", "bash", "shell"].includes(language)) shell.push(lines.join("\n").replaceAll(/^\s*\$ /gm, ""));
    // Une session de console mêle commandes et sorties.
    if (language === "console") shell.push(lines.flatMap((line) => /^\s*\$ (.*)$/.exec(line)?.[1] ?? []).join("\n"));
    // Ligne par ligne, suites réunies : une apostrophe de prose n'ouvre pas un
    // guillemet qui cacherait les lignes suivantes.
    if (language === "") possible.push(...lines.join("\n").replaceAll(/\\\n/g, " ").split("\n").map((line) => line.replace(/^\s*\$ /, "")));
    fence = undefined;
  };
  for (const line of text.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (fence !== undefined) {
      if (mark !== null && mark[2] === "" && (mark[1] as string).startsWith(fence.mark)) close();
      else fence.lines.push(line);
    } else if (mark !== null) fence = { mark: mark[1] as string, language: (mark[2] as string).toLowerCase(), lines: [] };
    else prose.push(line);
  }
  close();
  return { shell, possible, spans: [...prose.join("\n").matchAll(/(`+)([^`\n]+)\1/g)].map((match) => (match[2] as string).trim()) };
}

function shellProblems(code: string): string[] {
  const { commands, functions } = parseShell(code);
  return commands.flatMap((words) => {
    const missing = programs(words).filter((name) => /^[A-Za-z_][\w.+-]*$/.test(name) && !AVAILABLE.has(name) && !functions.has(name));
    return [...missing.map((name) => `${name} is not in the container`), ...networkProblems(words)];
  });
}

function possibleProblems(code: string): string[] {
  return parseShell(code).commands.flatMap((words) => {
    const missing = words.length > 1 ? programs(words).filter((name) => ABSENT.has(name)) : [];
    return [...missing.map((name) => `${name} is not in the container`), ...networkProblems(words)];
  });
}

const PREFIXES = new Set(["if", "then", "do", "else", "elif", "while", "until", "!", "{", "time"]);
const NO_COMMAND = new Set(["for", "select", "case", "function"]);
const WRAPPERS = new Set(["xargs", "exec", "env", "command", "nohup", "nice", "timeout", "time"]);
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;

const invocation = (words: readonly string[]) => words.slice(words.findIndex((word) => !PREFIXES.has(word) && !ASSIGNMENT.test(word)));

// Les programmes que lance une commande : le sien, celui d'un `xargs` ou d'un
// `env`, et ceux d'un `find -exec`.
function programs(words: readonly string[]): string[] {
  if (words.every((word) => PREFIXES.has(word) || ASSIGNMENT.test(word))) return [];
  const [name = "", ...rest] = invocation(words);
  if (NO_COMMAND.has(name)) return [];
  const executed = rest.flatMap((word, index) => (name === "find" && /^-(exec|execdir|ok|okdir)$/.test(word) ? [rest[index + 1] ?? ""] : []));
  const wrapped = WRAPPERS.has(name) ? rest.slice(Math.max(0, rest.findIndex((word) => /^[A-Za-z_./]/.test(word) && !ASSIGNMENT.test(word)))) : [];
  return [name, ...executed, ...(wrapped.length > 0 && /^[A-Za-z_./]/.test(wrapped[0] as string) ? programs(wrapped) : [])];
}

function networkProblems(words: readonly string[]): string[] {
  const names = programs(words);
  if (names.some((name) => name === "apt" || name === "apt-get") && words.some((word) => ["install", "update", "upgrade"].includes(word))) return ["system packages come from the network"];
  if (!names.some((name) => NETWORK.has(name))) return [];
  if (words.some((word) => /^playwright(@|$)/.test(word)) && words.includes("install")) return ["the browsers of Playwright come from the network"];
  // La valeur d'un en-tête ou d'un corps n'est pas une adresse appelée.
  const targets = words.filter((_, index) => !/^(-H|--header|-d|--data.*|-e|--referer)$/.test(words[index - 1] ?? ""));
  return targets.flatMap((word) => {
    const host = /[a-z][a-z+.-]*:\/\/(?:[^@/\s]*@)?([A-Za-z0-9][A-Za-z0-9.-]*)/i.exec(word)?.[1] ?? (names.includes("git") ? /^[\w.-]+@([\w.-]+):/.exec(word)?.[1] : undefined);
    return host === undefined || REACHABLE.has(host.toLowerCase()) ? [] : [`${host} is not reachable from the container`];
  });
}

// Découpe un script en commandes simples : guillemets, substitutions, documents
// en ligne, redirections, motifs de `case` et fonctions. Ce n'est pas un shell :
// assez pour nommer les programmes lancés.
function parseShell(code: string): { commands: string[][]; functions: Set<string> } {
  const commands: string[][] = [];
  const functions = new Set<string>();
  let words: string[] = [];
  let word: string | undefined;
  let redirected = false;
  let cases = 0;
  let heredocs: string[] = [];
  let at = 0;

  const nested = (inner: string) => {
    const parsed = parseShell(inner);
    commands.push(...parsed.commands);
    for (const name of parsed.functions) functions.add(name);
  };
  const endWord = () => {
    if (word !== undefined && !redirected) words.push(word);
    if (word !== undefined) redirected = false;
    word = undefined;
  };
  const endCommand = () => {
    endWord();
    redirected = false;
    if (words.length > 0) commands.push(words);
    words = [];
  };
  // Position après la parenthèse qui ferme celle ouverte juste avant `from`.
  const closing = (from: string, start: number) => {
    let depth = 1;
    let index = start;
    for (; index < from.length && depth > 0; index += 1) {
      const char = from[index];
      if (char === "\\") index += 1;
      else if (char === "'") index = Math.max(index, from.indexOf("'", index + 1));
      else if (char === "(") depth += 1;
      else if (char === ")") depth -= 1;
    }
    return index;
  };
  // `$(…)`, `${…}` et `` `…` `` à la position courante.
  const substitution = (): boolean => {
    const end = code.startsWith("$(", at) ? closing(code, at + 2) : code.startsWith("${", at) ? code.indexOf("}", at) + 1 : code[at] === "`" ? code.indexOf("`", at + 1) + 1 : 0;
    if (end <= at) return false;
    if (code[at] === "`") nested(code.slice(at + 1, end - 1));
    else if (code[at + 1] === "(" && code[at + 2] !== "(") nested(code.slice(at + 2, end - 1));
    word = `${word ?? ""}$`;
    at = end;
    return true;
  };
  // Le motif d'un `case`, jusqu'à sa parenthèse.
  const skipPattern = () => {
    const rest = /^\s*(?:esac\b|[^)]*\))/.exec(code.slice(at))?.[0];
    if (rest !== undefined && !rest.trimEnd().endsWith("esac")) at += rest.length;
  };

  while (at < code.length) {
    const char = code[at] as string;
    if (/\s/.test(char) && (word ?? words.at(-1)) === "in" && [...words, word].filter((other) => other !== undefined).at(-3) === "case") {
      word = undefined;
      words = [];
      cases += 1;
      skipPattern();
    } else if (char === "\\") {
      if (code[at + 1] !== "\n") word = `${word ?? ""}${code[at + 1] ?? ""}`;
      at += 2;
    } else if (char === "'") {
      const end = code.indexOf("'", at + 1);
      const stop = end === -1 ? code.length : end;
      word = `${word ?? ""}${code.slice(at + 1, stop)}`;
      at = stop + 1;
    } else if (char === '"') {
      word ??= "";
      at += 1;
      while (at < code.length && code[at] !== '"') {
        if (substitution()) continue;
        if (code[at] === "\\") at += 1;
        word += code[at] ?? "";
        at += 1;
      }
      at += 1;
    } else if (substitution()) {
      continue;
    } else if (char === "#" && word === undefined) {
      const end = code.indexOf("\n", at);
      at = end === -1 ? code.length : end;
    } else if (char === "<" || char === ">" || code.startsWith("&>", at)) {
      if (/^\d$/.test(word ?? "")) word = undefined;
      endWord();
      if (code.startsWith("<(", at) || code.startsWith(">(", at)) {
        const end = closing(code, at + 2);
        nested(code.slice(at + 2, end - 1));
        words.push("$");
        at = end;
        continue;
      }
      const heredoc = /^<<-?\s*(["']?)([\w.-]+)\1/.exec(code.slice(at));
      if (heredoc !== null) {
        heredocs.push(heredoc[2] as string);
        at += heredoc[0].length;
        continue;
      }
      redirected = true;
      at += (/^(&>>?|<<<|>>|[<>]&|[<>]\||<>|[<>])/.exec(code.slice(at))?.[0] ?? char).length;
    } else if (char === "\n") {
      endCommand();
      at += 1;
      for (const name of heredocs) {
        const end = new RegExp(`^\\t*${name.replaceAll(".", "\\.")}$`, "m").exec(code.slice(at));
        at = end === null ? code.length : at + end.index + end[0].length;
      }
      heredocs = [];
    } else if (char === "(" && words.length === 0 && word !== undefined && /^\(\s*\)/.test(code.slice(at))) {
      functions.add(word);
      word = undefined;
      at += (/^\(\s*\)/.exec(code.slice(at))?.[0] ?? "").length;
    } else if (";&|()".includes(char)) {
      endCommand();
      const arm = cases > 0 && code.startsWith(";;", at);
      at += arm ? 2 : 1;
      if (arm) skipPattern();
    } else if (/\s/.test(char)) {
      endWord();
      at += 1;
    } else {
      word = `${word ?? ""}${char}`;
      at += 1;
    }
  }
  endCommand();
  return { commands, functions };
}
