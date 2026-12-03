// Porte tsc (spec de l'étape 4, « `tsc --noEmit` », ADR 0009).
//
// Un résultat jugé, `type-check`, `failed` dès une erreur de tsc :
// - le TypeScript épinglé du banc (gates/tools/tsc/, 7.0.2), jamais celui du
//   candidat, installé à la préparation par `npm ci` du lock du banc dans un
//   conteneur de l'image d'exécution (décision de Karim du 01/12 : le paquet
//   natif de TypeScript 7 dépend de la plateforme du conteneur) ;
// - lancé sur une copie de travail de la copie construite, jetable (tsc -b y
//   écrit ses sorties), vidée de ses `.tsbuildinfo` (un cache du candidat
//   ferait passer tsc sans vérifier), dans l'image d'exécution, sans réseau,
//   avec les limites de la construction, par gates/tools/tsc/run.mjs ;
// - toujours avec `--noCheck false` : un `"noCheck": true` du candidat, à la
//   racine ou dans un projet référencé, ne coupe pas la vérification ;
// - sur le tsconfig.json du candidat tel quel. Sans tsconfig.json à la
//   racine, l'issue est `not-evaluable`, et le constat nomme les autres
//   tsconfig*.json de la racine, non lus (décision de Karim du 01/12) ;
// - avec des `references` (gabarit Vite : `"files": []`), `tsc -b --force`,
//   qui vérifie chaque projet référencé (décision de Karim du 01/12), sans
//   `--noEmit`, que tsc refuse avec un projet `composite` référencé
//   (`TS6310`, gates/tools/tsc/run.mjs) ;
// - `examined` : les sources TypeScript du candidat que tsc a vérifiées
//   (`.ts`, `.tsx`, `.mts`, `.cts`, hors déclarations et hors node_modules/),
//   lues dans `--listFiles`. Aucune donne `not-evaluable`, jamais `passed` :
//   un tsconfig.json qui ne vérifie aucune source TypeScript ne passe pas.
//
// `values` : `errors`, `checkedFiles`, `projects` (les tsconfig lus),
// `strict` (1 si chaque projet qui a des fichiers a `strict`, dans sa
// configuration résolue), `tsFiles` (les fichiers TS du dossier remis),
// `excludedFromProgram` (les sources TypeScript que tsc n'a pas vérifiées),
// `explicitAny`,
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
//   TypeScript lui-même, sur tout le texte du fichier hors des jetons
//   (`countInFile`) ;
// - `tsNocheck` : les fichiers dont un commentaire `//` de tête porte
//   `@ts-nocheck`, quelle que soit sa casse, la règle de pragma de TypeScript
//   (seuls les commentaires qui précèdent le premier élément du fichier sont
//   lus).
import { randomUUID } from "node:crypto";
import { access, copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { CommentDirectiveType, createScanner, getLeadingCommentRanges, getTrailingCommentRanges, LanguageVariant, type Node, SyntaxKind } from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import { NPM_REGISTRY } from "../runner/build.ts";
import { dockerUser } from "../runner/container-user.ts";
import { DOCKER_TIMEOUTS } from "../shared/docker-timeouts.ts";
import { spawnCommand } from "../shared/process.ts";
import { ROOT } from "../shared/root.ts";
import type { GateContext } from "./context.ts";
import { saveGateRaw } from "./raw.ts";
import type { Gate } from "./registry.ts";
import { judged } from "./result.ts";
import { ToolMissing } from "./tool-missing.ts";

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
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split("\\").join("/"))
    .filter((path) => !path.split("/").includes("node_modules"))
    .sort();
}

export interface TypeEscapes {
  explicitAny: number;
  tsIgnore: number;
  tsExpectError: number;
  tsNocheck: number;
}

// Source TypeScript : un fichier TypeScript qui n'est pas une déclaration
// (`.d.ts`, `.d.mts`, `.d.cts`, ni `.d.<ext>.ts` des extensions arbitraires).
export function isTsSource(path: string): boolean {
  return TS_EXTENSIONS.some((extension) => path.endsWith(extension)) && !/\.d\.(?:[^./]+\.)?[mc]?ts$/.test(path);
}

// Compte les contournements du typage dans `files`, relatifs à `dir`. Les
// fichiers sont ouverts par l'API dans un projet du banc qui ne résout ni
// import ni bibliothèque : seul leur arbre syntaxique sert.
export async function countTypeEscapes(folder: string, files: readonly string[]): Promise<TypeEscapes> {
  const escapes: TypeEscapes = { explicitAny: 0, tsIgnore: 0, tsExpectError: 0, tsNocheck: 0 };
  if (files.length === 0) return escapes;
  // Absolu : le projet du banc vit dans un autre dossier.
  const dir = resolve(folder);
  const project = await mkdtemp(join(tmpdir(), "mb-tsc-escapes-"));
  const api = new API({ cwd: project });
  try {
    const config = join(project, "tsconfig.json");
    const compilerOptions = { noLib: true, noResolve: true, types: [], jsx: "preserve", skipLibCheck: true };
    await writeFile(config, JSON.stringify({ compilerOptions, files: files.map((file) => resolve(dir, file)) }));
    const snapshot = api.updateSnapshot({ openProject: config });
    const program = snapshot.getProject(config)?.program;
    if (program === undefined) throw new Error("TypeScript did not open the project of the delivered files");
    for (const file of files) {
      const source = program.getSourceFile(resolve(dir, file));
      if (source === undefined) throw new Error(`TypeScript did not parse ${file}`);
      countInFile(source, source.text, escapes);
    }
  } finally {
    api.close();
    await rm(project, { recursive: true, force: true });
  }
  return escapes;
}

// Nœuds qui sont un seul jeton : seuls les commentaires qui les précèdent sont
// du texte à lire, le reste est le jeton lui-même (chaîne, gabarit).
const TOKEN_NODES = new Set<SyntaxKind>([
  SyntaxKind.Identifier,
  SyntaxKind.PrivateIdentifier,
  SyntaxKind.StringLiteral,
  SyntaxKind.NumericLiteral,
  SyntaxKind.BigIntLiteral,
  SyntaxKind.RegularExpressionLiteral,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.TemplateHead,
  SyntaxKind.TemplateMiddle,
  SyntaxKind.TemplateTail,
]);
// Texte JSX : aucun commentaire, tout est du texte (`<p>// @ts-ignore</p>`).
const JSX_TEXT = new Set<SyntaxKind>([SyntaxKind.JsxText, SyntaxKind.JsxTextAllWhiteSpaces]);

// Les directives sont lues sur tout le texte du fichier hors des jetons : pour
// chaque nœud, les intervalles que ses enfants ne couvrent pas (ponctuation,
// mots-clés et leurs commentaires), et tous les commentaires qui précèdent les
// nœuds qui sont un seul jeton : ceux de la même ligne, avant le retour à la
// ligne (`getTrailingCommentRanges`), puis ceux des lignes suivantes
// (`getLeadingCommentRanges`, qui saute les premiers sauf en tête de
// fichier), sans doublon. Le texte JSX n'a aucun commentaire. Chaque
// intervalle passe au scanner de TypeScript, qui reconnaît les directives
// comme le fait tsc. Une directive que l'arbre ne rattache à aucun nœud est
// ainsi lue (`{/* @ts-ignore */}` en JSX), comme une directive en fin de
// ligne. L'API de TypeScript 7 n'expose pas les directives que son analyseur
// a relevées. Le compte est éprouvé contre tsc 7.0.2 sur un corpus
// (tests/gates/tsc-directives.test.ts).
function countInFile(source: Node, text: string, escapes: TypeEscapes): void {
  const gaps: [number, number][] = [];
  const visit = (node: Node): undefined => {
    if (node.kind === SyntaxKind.AnyKeyword) escapes.explicitAny++;
    if (JSX_TEXT.has(node.kind)) return undefined;
    if (TOKEN_NODES.has(node.kind)) {
      const comments = new Map<number, number>();
      for (const { pos, end } of [...(getTrailingCommentRanges(text, node.pos) ?? []), ...(getLeadingCommentRanges(text, node.pos) ?? [])]) comments.set(pos, end);
      for (const [pos, end] of comments) gaps.push([pos, end]);
      return undefined;
    }
    let cursor = node.pos;
    node.forEachChild((child) => {
      if (child.pos > cursor) gaps.push([cursor, child.pos]);
      cursor = Math.max(cursor, child.end);
      visit(child);
      return undefined;
    });
    if (node.end > cursor) gaps.push([cursor, node.end]);
    return undefined;
  };
  visit(source);
  for (const [pos, end] of gaps) {
    const scanner = createScanner(false, LanguageVariant.Standard, text.slice(pos, end));
    while (scanner.scan() !== SyntaxKind.EndOfFile);
    for (const { type } of scanner.getCommentDirectives() ?? []) {
      if (type === CommentDirectiveType.Ignore) escapes.tsIgnore++;
      else if (type === CommentDirectiveType.ExpectError) escapes.tsExpectError++;
    }
  }
  if ((getLeadingCommentRanges(text, 0) ?? []).some(({ pos, end }) => isNocheckPragma(text.slice(pos, end)))) escapes.tsNocheck++;
}

// Pragma `@ts-nocheck` : un commentaire `//` (ou `///`) dont le texte, après
// les blancs, commence par `@ts-nocheck`, suivi d'un blanc ou de la fin. Le
// nom se lit sans tenir compte de la casse, comme TypeScript (`// @TS-NOCHECK`
// est actif, essai sur tsc 7.0.2).
function isNocheckPragma(comment: string): boolean {
  if (!comment.startsWith("//")) return false;
  const body = comment.replace(/^\/\/\/?/, "").trimStart().toLowerCase();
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
  // Sources TypeScript du candidat vérifiées (ni `.js`, ni `.json`, ni
  // déclaration), relatives à sa racine, triées.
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
    .filter((path) => !path.split("/").includes("node_modules") && isTsSource(path))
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
export async function runContainer(name: string, args: readonly string[], signal: AbortSignal, timeoutMs = DOCKER_TIMEOUTS.gateContainer): Promise<{ code: number; stdout: string; stderr: string }> {
  const stop = () => void spawnCommand("docker", ["rm", "--force", name], { allowFailure: true }).catch(() => undefined);
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await spawnCommand("docker", ["run", "--rm", "--name", name, ...args], { allowFailure: true, abort: signal, timeoutMs });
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
    await removeBuildInfo(candidate);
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

// Supprime les `.tsbuildinfo` de la copie de travail : un cache laissé par le
// candidat, périmé ou forgé, ferait passer tsc sans vérifier (essai sur
// 7.0.2, en mode `-p` avec `incremental`).
async function removeBuildInfo(dir: string): Promise<void> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  await Promise.all(entries.filter((entry) => entry.isFile() && entry.name.endsWith(".tsbuildinfo")).map((entry) => rm(join(entry.parentPath, entry.name))));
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
        const values = { errors: 0, checkedFiles: 0, projects: 0, excludedFromProgram: files.filter(isTsSource).length, ...common };
        return [judged({ gate: GATE, name: RESULT, examined: 0, passed: true, findings: [await missingTsconfigFinding(context.candidateDir)], values })];
      }
      const run = await runTsc(context, tools);
      const [path, digest] = await saveGateRaw(context.rawDir, GATE, "run.json", `${JSON.stringify(run, null, 2)}\n`);
      const { errors, checkedFiles, strict } = readTscRun(run);
      const checked = new Set(checkedFiles);
      const values = { errors: errors.length, checkedFiles: checkedFiles.length, projects: run.configs.length, strict: strict ? 1 : 0, excludedFromProgram: files.filter((file) => isTsSource(file) && !checked.has(file)).length, ...common };
      return [judged({ gate: GATE, name: RESULT, examined: checkedFiles.length, passed: errors.length === 0, findings: errors, values, raw: { [path]: digest } })];
    } finally {
      await rm(tools, { recursive: true, force: true });
    }
  },
};
