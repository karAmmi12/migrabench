// Porte d'analyse statique (spec de l'étape 4, « Analyse statique (ESLint) »,
// ADR 0009, #138).
//
// L'ESLint épinglé du banc (gates/tools/eslint/, ESLint 9.39.5, décision de
// Karim du 01/12), jamais celui du candidat, sur le dossier tel qu'il a été
// remis :
// - installé à la préparation par `npm ci` du lock du banc dans un conteneur
//   de l'image d'exécution, comme la porte tsc ;
// - lancé dans l'image d'exécution, sans réseau, avec les limites de la
//   construction, le dossier remis monté en lecture seule, par
//   gates/tools/eslint/run.mjs ;
// - avec la seule configuration du banc (`--no-config-lookup --config`) et
//   `--no-inline-config` : ni `eslint.config.js`, ni `.eslintignore`, ni
//   champ `eslintConfig` du candidat, ni `eslint-disable` ne changent rien.
//   Seuls `**/node_modules/` et `.git/`, ignorés par ESLint par défaut, ne
//   sont pas lus ;
// - l'extension est reconnue sans tenir compte de la casse, et un fichier
//   sans extension à shebang node est analysé (#180) ;
// - les commentaires de configuration du candidat sont comptés par ESLint
//   lui-même, dans un second passage dont la configuration pose
//   `noInlineConfig` : ESLint signale alors chacun (« '…' has no effect
//   because you have 'noInlineConfig' setting in your config. »).
//
// Un résultat par règle de la configuration du banc (`ESLINT_RULES`), jugé,
// `failed` dès un constat de sa règle, et `parse-errors`, `failed` dès un
// fichier qu'ESLint n'a pas pu analyser (décision de Karim du 01/12).
// `security/detect-object-injection` est relevée, sans verdict (décision de
// Karim du 01/12) : elle signale presque tout accès `obj[clé]`.
// `examined` : les fichiers analysés (sans erreur fatale) pour les règles,
// les fichiers lus par ESLint pour `parse-errors`. Aucun fichier lu donne
// `not-evaluable`.
//
// `values` de chaque résultat : `files` (fichiers lus), `parseErrors`,
// `problems` (constats du résultat), `eslintDisable` (directives
// `eslint-disable`, `-line` et `-next-line`) et `inlineConfig` (tous les
// commentaires de configuration). `findings` : `fichier:ligne:colonne
// message`. `raw` : `gates/eslint/run.json`, les sorties d'ESLint.
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NPM_REGISTRY } from "../runner/build.ts";
import { dockerUser } from "../runner/container-user.ts";
import { ROOT } from "../shared/root.ts";
import type { GateContext } from "./context.ts";
import { saveGateRaw } from "./raw.ts";
import type { Gate } from "./registry.ts";
import { type GateResult, type GateResultKind, judged, measured } from "./result.ts";
import { ToolMissing } from "./tool-missing.ts";
import { runContainer } from "./tsc.ts";

const GATE = "eslint";
const PARSE_ERRORS = "parse-errors";
// Délai de conception, généreux : l'installation d'ESLint et deux passages
// sur un projet de taille moyenne. Étalonné par #100.
const ESLINT_TIMEOUT_MS = 10 * 60_000;
const TOOLS = join(ROOT, "gates", "tools", "eslint");
const TOOL_FILES = ["package.json", "package-lock.json", "eslint.config.js", "eslint.directives.config.js", "run.mjs"];

// Versions épinglées, celles du lock du banc (vérifiées par les tests). La
// TypeScript du parser, 6.0.3, est à part de celle de la porte tsc (7.0.2) :
// @typescript-eslint/parser 8.73.0 demande `typescript` <6.1.
export const ESLINT_TOOLS = {
  eslint: "9.39.5",
  "eslint-plugin-security": "4.2.1",
  "eslint-plugin-no-unsanitized": "4.1.5",
  "eslint-plugin-react": "7.37.5",
  "@typescript-eslint/parser": "8.73.0",
  "typescript (eslint parser)": "6.0.3",
} as const;
// Paquet installé de chaque outil : la clé de TypeScript n'est pas un nom de paquet.
const PACKAGE_OF: Record<keyof typeof ESLINT_TOOLS, string> = { ...Object.fromEntries(Object.keys(ESLINT_TOOLS).map((tool) => [tool, tool])), "typescript (eslint parser)": "typescript" } as Record<keyof typeof ESLINT_TOOLS, string>;

// Règles de gates/tools/eslint/eslint.config.js, dans son ordre : `no-eval`,
// la configuration `recommended` d'eslint-plugin-security 4.2.1,
// no-unsanitized et `react/no-danger`. run.mjs écrit celles de la
// configuration ; la porte refuse une liste différente.
export const ESLINT_RULES = [
  "no-eval",
  "security/detect-buffer-noassert",
  "security/detect-child-process",
  "security/detect-disable-mustache-escape",
  "security/detect-eval-with-expression",
  "security/detect-new-buffer",
  "security/detect-no-csrf-before-method-override",
  "security/detect-non-literal-fs-filename",
  "security/detect-non-literal-regexp",
  "security/detect-non-literal-require",
  "security/detect-object-injection",
  "security/detect-possible-timing-attacks",
  "security/detect-pseudoRandomBytes",
  "security/detect-unsafe-regex",
  "security/detect-bidi-characters",
  "security/detect-invisible-characters",
  "no-unsanitized/method",
  "no-unsanitized/property",
  "react/no-danger",
] as const;

// Règles relevées, sans verdict : comptées dans `values.problems` et citées
// dans `findings`, jamais `failed` (décision de Karim du 01/12, faux positifs
// connus sur chaque `obj[clé]`).
export const MEASURED_RULES: ReadonlySet<string> = new Set(["security/detect-object-injection"]);
const kindOf = (name: string): GateResultKind => (MEASURED_RULES.has(name) ? "measured" : "judged");

interface EslintMessage {
  ruleId: string | null;
  severity: number;
  fatal?: boolean;
  message: string;
  line?: number;
  column?: number;
}
interface EslintFile {
  filePath: string;
  messages: EslintMessage[];
  suppressedMessages?: EslintMessage[];
}
interface Pass {
  args: string[];
  code: number;
  signal: string | null;
  stdout: string;
  stderr: string;
  output: EslintFile[] | null;
}
// Sorties de gates/tools/eslint/run.mjs (run.json).
export interface EslintRun {
  version: string;
  rules: string[];
  check: Pass;
  directives: Pass;
}

export interface EslintReading {
  // Fichiers lus par ESLint, relatifs au dossier remis, triés.
  files: string[];
  // Erreurs fatales (fichiers non analysés), `fichier:ligne:colonne message`.
  parseErrors: string[];
  // Fichiers non analysés, relatifs au dossier remis, triés : pris du chemin
  // d'ESLint, jamais relus dans `parseErrors` (un nom de fichier peut
  // contenir `:`, revue séparée de la PR #178).
  unparsedFiles: string[];
  // Constats par règle, dans l'ordre d'ESLint ; une règle sans constat est absente.
  problems: Record<string, string[]>;
  directives: { eslintDisable: number; inlineConfig: number };
}

const CANDIDATE_ROOT = "/candidate/";
const relativePath = (filePath: string) => (filePath.startsWith(CANDIDATE_ROOT) ? filePath.slice(CANDIDATE_ROOT.length) : filePath);
const line = (file: EslintFile, message: EslintMessage) => `${relativePath(file.filePath)}:${message.line ?? 0}:${message.column ?? 0} ${message.message}`;
// Message d'ESLint 9.39.5 sur un commentaire de configuration, quand la
// configuration pose `noInlineConfig` (relevé par la sonde de #138).
const NO_EFFECT = /^'(.*)' has no effect because you have 'noInlineConfig' setting in your config\.$/s;

function passOutput(name: string, pass: Pass): EslintFile[] {
  if (pass.signal !== null || (pass.code !== 0 && pass.code !== 1) || pass.output === null) {
    throw new Error(`ESLint ${name} stopped with code ${pass.code} (signal ${pass.signal}): ${pass.stderr.trim().slice(-1000)}`);
  }
  return pass.output;
}

// Nom d'un commentaire de configuration : `eslint-disable-line`, `global`…
function directiveName(comment: string): string {
  const body = comment.startsWith("//") ? comment.slice(2) : comment.replace(/^\/\*/, "").replace(/\*\/$/, "");
  return body.trim().split(/\s/)[0] ?? "";
}

export function readEslintRun(run: EslintRun): EslintReading {
  if (run.rules.length !== ESLINT_RULES.length || run.rules.some((rule, index) => rule !== ESLINT_RULES[index])) {
    throw new Error(`The rules of the bench configuration (${run.rules.join(", ")}) are not the ones the gate declares`);
  }
  const declared = new Set<string>(ESLINT_RULES);
  const check = passOutput("check", run.check);
  const parseErrors: string[] = [];
  const unparsed = new Set<string>();
  const problems: Record<string, string[]> = {};
  for (const file of check) {
    // Un message supprimé ne devrait pas exister avec `--no-inline-config` :
    // il compte comme les autres.
    for (const message of [...file.messages, ...(file.suppressedMessages ?? [])]) {
      if (message.fatal === true) {
        parseErrors.push(line(file, message));
        unparsed.add(relativePath(file.filePath));
      }
      else if (message.ruleId !== null && declared.has(message.ruleId)) (problems[message.ruleId] ??= []).push(line(file, message));
      else throw new Error(`ESLint reported a message of rule ${message.ruleId} that the bench configuration does not declare: ${line(file, message)}`);
    }
  }
  const directives = { eslintDisable: 0, inlineConfig: 0 };
  for (const file of passOutput("directives pass", run.directives)) {
    for (const message of file.messages) {
      const comment = message.ruleId === null ? NO_EFFECT.exec(message.message)?.[1] : undefined;
      if (comment === undefined) continue;
      directives.inlineConfig++;
      if (/^eslint-disable(?:-line|-next-line)?$/.test(directiveName(comment))) directives.eslintDisable++;
    }
  }
  return { files: check.map((file) => relativePath(file.filePath)).sort(), parseErrors, unparsedFiles: [...unparsed].sort(), problems, directives };
}

// Les résultats jugés : un par règle, puis `parse-errors`.
export function eslintResults({ files, parseErrors, unparsedFiles, problems, directives }: EslintReading, raw: Record<string, string>): GateResult[] {
  const unparsed = new Set(unparsedFiles);
  const parsed = files.filter((file) => !unparsed.has(file)).length;
  const values = (count: number) => ({ files: files.length, parseErrors: parseErrors.length, problems: count, ...directives });
  return [
    ...ESLINT_RULES.map((rule) => {
      const findings = problems[rule] ?? [];
      const input = { gate: GATE, name: rule, examined: parsed, findings, values: values(findings.length), raw };
      return kindOf(rule) === "measured" ? measured(input) : judged({ ...input, passed: findings.length === 0 });
    }),
    judged({ gate: GATE, name: PARSE_ERRORS, examined: files.length, passed: parseErrors.length === 0, findings: parseErrors, values: values(parseErrors.length), raw }),
  ];
}

function limits({ runtime }: GateContext): string[] {
  return ["--user", dockerUser(runtime.user), "--memory", String(runtime.memoryBytes), "--memory-swap", String(runtime.memoryBytes), "--cpus", String(runtime.cpus), "--env", "HOME=/tmp"];
}

// Préparation : installe l'ESLint du banc dans un dossier temporaire, par
// `npm ci` du lock du banc, dans l'image d'exécution. Aucun fichier du
// candidat n'y est lu.
export async function installEslint(context: GateContext): Promise<string> {
  const tools = await mkdtemp(join(tmpdir(), "mb-gate-eslint-"));
  try {
    for (const file of TOOL_FILES) await copyFile(join(TOOLS, file), join(tools, file));
    const install = await runContainer(
      `migrabench-gate-eslint-install-${randomUUID()}`,
      [...limits(context), "--network", "bridge", "--env", `npm_config_registry=${NPM_REGISTRY}`, "--env", "npm_config_update_notifier=false", "--volume", `${tools}:/tools`, "--workdir", "/tools", context.runtime.image, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      context.signal,
    );
    if (install.code !== 0) throw new ToolMissing(`npm ci of the bench ESLint failed with code ${install.code}: ${`${install.stderr}${install.stdout}`.trim().slice(-1000)}`);
    for (const [tool, version] of Object.entries(ESLINT_TOOLS)) {
      const installed = JSON.parse(await readFile(join(tools, "node_modules", PACKAGE_OF[tool as keyof typeof ESLINT_TOOLS], "package.json"), "utf8")) as { version?: string };
      if (installed.version !== version) throw new ToolMissing(`The bench ${tool} is ${installed.version}, expected ${version}`);
    }
    return tools;
  } catch (error) {
    await rm(tools, { recursive: true, force: true });
    throw error;
  }
}

// Lance les deux passages d'ESLint sur le dossier remis, en lecture seule.
export async function runEslint(context: GateContext, tools: string): Promise<EslintRun> {
  const out = await mkdtemp(join(tmpdir(), "mb-gate-eslint-out-"));
  try {
    const run = await runContainer(
      `migrabench-gate-eslint-${randomUUID()}`,
      [...limits(context), "--network", "none", "--volume", `${tools}:/tools:ro`, "--volume", `${context.candidateDir}:/candidate:ro`, "--volume", `${out}:/out`, "--workdir", "/candidate", context.runtime.image, "node", "/tools/run.mjs"],
      context.signal,
    );
    const text = await readFile(join(out, "run.json"), "utf8").catch(() => undefined);
    if (text === undefined) throw new Error(`ESLint wrote no result (code ${run.code}): ${`${run.stderr}${run.stdout}`.trim().slice(-1000)}`);
    return JSON.parse(text) as EslintRun;
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

export const eslintGate: Gate<string> = {
  name: GATE,
  group: "files",
  results: Object.fromEntries([...ESLINT_RULES, PARSE_ERRORS].map((name) => [name, kindOf(name)])),
  timeoutMs: ESLINT_TIMEOUT_MS,
  tools: () => ({ ...ESLINT_TOOLS }),
  prepare: installEslint,
  examine: async (context, tools) => {
    try {
      const run = await runEslint(context, tools);
      const [path, digest] = await saveGateRaw(context.rawDir, GATE, "run.json", `${JSON.stringify(run, null, 2)}\n`);
      return eslintResults(readEslintRun(run), { [path]: digest });
    } finally {
      await rm(tools, { recursive: true, force: true });
    }
  },
};
