// Porte tsc (spec de l'étape 4, « `tsc --noEmit` », ADR 0009).
//
// Un résultat jugé, `type-check`, `failed` dès une erreur de tsc :
// - le TypeScript épinglé du banc (gates/tools/tsc/, 7.0.2), jamais celui du
//   candidat, installé à la préparation par `npm ci` du lock du banc dans un
//   conteneur de l'image d'exécution (décision de Karim du 01/12 : le paquet
//   natif de TypeScript 7 dépend de la plateforme du conteneur) ;
// - lancé sur une copie de travail de la copie construite (tsc -b écrit ses
//   `.tsbuildinfo`), dans l'image d'exécution, sans réseau, avec les limites
//   de la construction, par gates/tools/tsc/run.mjs ;
// - sur le tsconfig.json du candidat tel quel. Sans tsconfig.json à la
//   racine, l'issue est `not-evaluable`, et le constat nomme les autres
//   tsconfig*.json de la racine, non lus (décision de Karim du 01/12) ;
// - avec des `references` (gabarit Vite : `"files": []`), `tsc -b --force
//   --noEmit`, qui vérifie chaque projet référencé (décision de Karim du
//   01/12). La documentation de TypeScript ne dit rien de `--noEmit` avec
//   `-b` ; l'essai sur 7.0.2 montre qu'il est accepté (gates/tools/tsc/run.mjs) ;
// - `examined` : les fichiers du candidat que tsc a vérifiés (hors
//   node_modules/), lus dans `--listFiles`. Aucun donne `not-evaluable`,
//   jamais `passed` : un tsconfig.json qui ne vérifie rien ne passe pas.
//
// `values` : `errors`, `checkedFiles`, `projects` (les tsconfig lus),
// `strict` (1 si chaque projet qui a des fichiers a `strict`, dans sa
// configuration résolue), `tsFiles` (les fichiers TS du dossier remis),
// `excludedFromProgram` (ceux que tsc n'a pas vérifiés), `explicitAny`,
// `tsIgnore`, `tsExpectError` et `tsNocheck`. `findings` : la première ligne
// de chaque erreur. `raw` : `gates/tsc/run.json`, les sorties de tsc.
//
// Contournements du typage, comptés sur tous les fichiers TypeScript du
// dossier remis (hors node_modules/) avec l'API de TypeScript, épinglé par le
// banc. Les fichiers sont seulement analysés, jamais exécutés :
// - `explicitAny` : les nœuds `AnyKeyword` de l'arbre syntaxique, c'est-à-dire
//   les `any` écrits comme types. Ni une chaîne, ni un commentaire, ni
//   `company`, ni une variable nommée `any` ne comptent ;
// - `tsIgnore`, `tsExpectError` : les directives reconnues par le scanner de
//   TypeScript lui-même, sur chaque commentaire de l'arbre ;
// - `tsNocheck` : les fichiers dont un commentaire `//` de tête porte
//   `@ts-nocheck`, la règle de pragma de TypeScript (seuls les commentaires
//   qui précèdent le premier élément du fichier sont lus).
import { randomUUID } from "node:crypto";
import { access, copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createScanner, getLeadingCommentRanges, getTrailingCommentRanges, LanguageVariant, type Node, SyntaxKind } from "typescript/unstable/ast";
import { CommentDirectiveType } from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import { NPM_REGISTRY } from "../runner/build.ts";
import { dockerUser } from "../runner/container-user.ts";
import { spawnCommand } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";
import type { GateContext } from "./context.ts";
import { saveGateRaw } from "./raw.ts";
import { type Gate, ToolMissing } from "./registry.ts";
import { judged } from "./result.ts";

const GATE = "tsc";
const RESULT = "type-check";
// Délai de conception, généreux : l'installation de TypeScript et la
// vérification d'un projet de taille moyenne. Étalonné par #100.
const TSC_TIMEOUT_MS = 10 * 60_000;
// Dossier du banc : le lock de TypeScript et le script lancé dans le conteneur.
const TOOLS = join(ROOT, "gates", "tools", "tsc");
// Version épinglée, celle du lock du banc (vérifiée par les tests).
export const TSC_VERSION = "7.0.2";

// Extensions des fichiers TypeScript, déclarations comprises (`.d.ts`).
const TS_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts"];

// Fichiers TypeScript du dossier, relatifs à lui, triés, sans rien sous un
// dossier node_modules/. Les liens symboliques ne sont pas suivis.
export async function deliveredTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && TS_EXTENSIONS.some((extension) => entry.name.endsWith(extension)))
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1).split("\\").join("/"))
    .filter((path) => !path.split("/").includes("node_modules"))
    .sort();
}

export interface TypeEscapes {
  explicitAny: number;
  tsIgnore: number;
  tsExpectError: number;
  tsNocheck: number;
}

// Compte les contournements du typage dans `files`, relatifs à `dir`. Les
// fichiers sont ouverts par l'API dans un projet du banc qui ne résout ni
// import ni bibliothèque : seul leur arbre syntaxique sert.
export async function countTypeEscapes(dir: string, files: readonly string[]): Promise<TypeEscapes> {
  const escapes: TypeEscapes = { explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 };
  if (files.length === 0) return escapes;
  const project = await mkdtemp(join(tmpdir(), "mb-tsc-escapes-"));
  const api = new API({ cwd: project });
  try {
    const config = join(project, "tsconfig.json");
    const compilerOptions = { noLib: true, noResolve: true, types: [], jsx: "preserve", skipLibCheck: true };
    await writeFile(config, JSON.stringify({ compilerOptions, files: files.map((file) => join(dir, file)) }));
    const snapshot = api.updateSnapshot({ openProject: config });
    const program = snapshot.getProject(config)?.program;
    if (program === undefined) throw new Error("TypeScript did not open the project of the delivered files");
    for (const file of files) {
      const source = program.getSourceFile(join(dir, file));
      if (source === undefined) throw new Error(`TypeScript did not parse ${file}`);
      countInFile(source, source.text, escapes);
    }
  } finally {
    api.close();
    await rm(project, { recursive: true, force: true });
  }
  return escapes;
}

function countInFile(source: Node, text: string, escapes: TypeEscapes): void {
  const comments = new Map<number, number>();
  const collect = (ranges: readonly { pos: number; end: number }[] | undefined) => {
    for (const { pos, end } of ranges ?? []) comments.set(pos, end);
  };
  const visit = (node: Node): undefined => {
    if (node.kind === SyntaxKind.AnyKeyword) escapes.explicitAny++;
    collect(getLeadingCommentRanges(text, node.pos));
    collect(getTrailingCommentRanges(text, node.end));
    node.forEachChild(visit);
    return undefined;
  };
  visit(source);
  // Commentaires de fin de fichier, après le dernier élément.
  collect(getLeadingCommentRanges(text, source.end));
  for (const [pos, end] of comments) {
    const scanner = createScanner(true, LanguageVariant.Standard, text.slice(pos, end));
    scanner.scan();
    for (const { type } of scanner.getCommentDirectives() ?? []) {
      if (type === CommentDirectiveType.Ignore) escapes.tsIgnore++;
      else if (type === CommentDirectiveType.ExpectError) escapes.tsExpectError++;
    }
  }
  if ((getLeadingCommentRanges(text, 0) ?? []).some(({ pos, end }) => isNocheckPragma(text.slice(pos, end)))) escapes.tsNocheck++;
}

// Pragma `@ts-nocheck` : un commentaire `//` (ou `///`) dont le texte, après
// les blancs, commence par `@ts-nocheck`, suivi d'un blanc ou de la fin.
function isNocheckPragma(comment: string): boolean {
  if (!comment.startsWith("//")) return false;
  const body = comment.replace(/^\/\/\/?/, "").trimStart();
  return body === "@ts-nocheck" || (body.startsWith("@ts-nocheck") && /\s/.test(body.charAt("@ts-nocheck".length)));
}

// Sorties de gates/tools/tsc/run.mjs (run.json).
interface Command {
  args: string[];
  code: number;
  signal: string | null;
  stdout: string;
  stderr: string;
}
export interface TscRun {
  version: string;
  mode: "project" | "build";
  configs: { path: string; references: string[]; showConfig: Command }[];
  check: Command;
}

export interface TscReading {
  // Première ligne de chaque erreur, dans l'ordre de tsc.
  errors: string[];
  // Fichiers du candidat vérifiés, relatifs à sa racine, triés.
  checkedFiles: string[];
  strict: boolean;
}

// Une erreur de tsc avec `--pretty false` : `fichier(ligne,colonne): error
// TSnnnn: …`, ou `error TSnnnn: …` sans fichier. Les lignes suivantes d'une
// même erreur sont en retrait.
const ERROR_LINE = /^(?:\S.*\(\d+,\d+\): )?error TS\d+: /;
const CANDIDATE_ROOT = "/candidate/";

export function readTscRun(run: TscRun): TscReading {
  const { check } = run;
  const lines = check.stdout.split("\n");
  const errors = lines.filter((line) => ERROR_LINE.test(line));
  if (check.signal !== null || (check.code !== 0 && errors.length === 0)) {
    throw new Error(`tsc stopped without a type error (code ${check.code}, signal ${check.signal}): ${check.stderr.trim().slice(0, 500)}`);
  }
  const checkedFiles = [...new Set(lines.filter((line) => line.startsWith(CANDIDATE_ROOT)).map((line) => line.slice(CANDIDATE_ROOT.length)))]
    .filter((path) => !path.split("/").includes("node_modules"))
    .sort();
  const projects = run.configs.flatMap(({ showConfig }) => {
    try {
      const config = JSON.parse(showConfig.stdout) as { compilerOptions?: { strict?: unknown }; files?: unknown[] };
      return (config.files ?? []).length > 0 ? [config.compilerOptions?.strict === true] : [];
    } catch {
      return [false];
    }
  });
  return { errors, checkedFiles, strict: projects.length > 0 && projects.every(Boolean) };
}

// Constat d'un candidat sans tsconfig.json à la racine : les autres
// tsconfig*.json de la racine, non lus (décision de Karim du 01/12).
export async function missingTsconfigFinding(candidateDir: string): Promise<string> {
  const others = (await readdir(candidateDir)).filter((name) => name.startsWith("tsconfig") && name.endsWith(".json")).sort();
  if (others.length === 0) return "pas de tsconfig.json à la racine";
  const list = others.length === 1 ? others[0] : `${others.slice(0, -1).join(", ")} et ${others.at(-1)}`;
  return `pas de tsconfig.json à la racine ; ${list} ${others.length === 1 ? "présent mais non lu" : "présents mais non lus"}`;
}

// Lance un conteneur nommé, arrêté et supprimé si la porte est interrompue.
async function runContainer(name: string, args: readonly string[], signal: AbortSignal): Promise<{ code: number; stdout: string; stderr: string }> {
  const stop = () => void spawnCommand("docker", ["rm", "--force", name], { allowFailure: true });
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await spawnCommand("docker", ["run", "--rm", "--name", name, ...args], { allowFailure: true, abort: signal });
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

function limits({ runtime }: GateContext): string[] {
  return ["--user", dockerUser(runtime.user), "--memory", String(runtime.memoryBytes), "--memory-swap", String(runtime.memoryBytes), "--cpus", String(runtime.cpus), "--env", "HOME=/tmp"];
}

// Préparation : installe le TypeScript du banc dans un dossier temporaire,
// par `npm ci` du lock du banc, dans l'image d'exécution. Aucun code du
// candidat n'y tourne.
export async function installTsc(context: GateContext): Promise<string> {
  const tools = await mkdtemp(join(tmpdir(), "mb-gate-tsc-"));
  try {
    for (const file of ["package.json", "package-lock.json", "run.mjs"]) await copyFile(join(TOOLS, file), join(tools, file));
    const install = await runContainer(
      `migrabench-gate-tsc-install-${randomUUID()}`,
      [...limits(context), "--network", "bridge", "--env", `npm_config_registry=${NPM_REGISTRY}`, "--env", "npm_config_update_notifier=false", "--volume", `${tools}:/tools`, "--workdir", "/tools", context.runtime.image, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      context.signal,
    );
    if (install.code !== 0) throw new ToolMissing(`npm ci of the bench TypeScript failed with code ${install.code}: ${`${install.stderr}${install.stdout}`.trim().slice(-1000)}`);
    const installed = JSON.parse(await readFile(join(tools, "node_modules", "typescript", "package.json"), "utf8")) as { version?: string };
    if (installed.version !== TSC_VERSION) throw new ToolMissing(`The bench TypeScript is ${installed.version}, expected ${TSC_VERSION}`);
    return tools;
  } catch (error) {
    await rm(tools, { recursive: true, force: true });
    throw error;
  }
}

// Lance tsc sur une copie de travail de la copie construite.
export async function runTsc(context: GateContext, tools: string): Promise<TscRun> {
  const work = await mkdtemp(join(tmpdir(), "mb-gate-tsc-work-"));
  try {
    const candidate = join(work, "candidate");
    const out = join(work, "out");
    await cp(context.builtCopyDir, candidate, { recursive: true, verbatimSymlinks: true });
    await mkdir(out);
    const run = await runContainer(
      `migrabench-gate-tsc-${randomUUID()}`,
      [...limits(context), "--network", "none", "--volume", `${tools}:/tools:ro`, "--volume", `${candidate}:/candidate`, "--volume", `${out}:/out`, "--workdir", "/candidate", context.runtime.image, "node", "/tools/run.mjs"],
      context.signal,
    );
    const file = join(out, "run.json");
    if (!(await exists(file))) throw new Error(`tsc wrote no result (code ${run.code}): ${`${run.stderr}${run.stdout}`.trim().slice(-1000)}`);
    return JSON.parse(await readFile(file, "utf8")) as TscRun;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export const tscGate: Gate<string> = {
  name: GATE,
  group: "files",
  results: { [RESULT]: "judged" },
  timeoutMs: TSC_TIMEOUT_MS,
  tools: () => ({ typescript: TSC_VERSION }),
  prepare: installTsc,
  examine: async (context, tools) => {
    try {
      const files = await deliveredTsFiles(context.candidateDir);
      const escapes = await countTypeEscapes(context.candidateDir, files);
      const common = { tsFiles: files.length, ...escapes };
      if (!(await exists(join(context.candidateDir, "tsconfig.json")))) {
        const values = { errors: 0, checkedFiles: 0, projects: 0, excludedFromProgram: files.length, ...common };
        return [judged({ gate: GATE, name: RESULT, examined: 0, passed: true, findings: [await missingTsconfigFinding(context.candidateDir)], values })];
      }
      const run = await runTsc(context, tools);
      const [path, digest] = await saveGateRaw(context.rawDir, GATE, "run.json", `${JSON.stringify(run, null, 2)}\n`);
      const { errors, checkedFiles, strict } = readTscRun(run);
      const checked = new Set(checkedFiles);
      const values = { errors: errors.length, checkedFiles: checkedFiles.length, projects: run.configs.length, strict: strict ? 1 : 0, excludedFromProgram: files.filter((file) => !checked.has(file)).length, ...common };
      return [judged({ gate: GATE, name: RESULT, examined: checkedFiles.length, passed: errors.length === 0, findings: errors, values, raw: { [path]: digest } })];
    } finally {
      await rm(tools, { recursive: true, force: true });
    }
  },
};
