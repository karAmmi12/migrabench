// Porte tsc (gates/tsc.ts) : script du banc lancé dans l'image d'exécution,
// sans réseau, par `node /tools/run.mjs`. Il lance le TypeScript épinglé du
// banc (ADR 0009), installé sous /tools par la préparation de la porte, sur
// la copie de travail du candidat montée sous /candidate, et écrit ses
// sorties brutes dans /out/run.json. L'analyse est faite par le banc
// (gates/tsc.ts), jamais ici.
//
// - `--showConfig` sur tsconfig.json, puis sur chaque projet référencé, de
//   proche en proche : la configuration résolue (`extends` compris) donne
//   `strict` et les fichiers de chaque projet ;
// - sans référence : `tsc --noEmit -p tsconfig.json` ;
// - avec des références (gabarit Vite : `"files": []` et deux projets
//   référencés) : `tsc -b --force --noEmit`, qui vérifie chaque projet
//   référencé. `--force` : un projet que la construction du candidat a laissé
//   à jour (`.tsbuildinfo`) serait sinon sauté sans être vérifié.
// `--listFiles` donne les fichiers de chaque programme.
import { spawnSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const TSC = "/tools/node_modules/typescript/bin/tsc";
const CANDIDATE = "/candidate";
// Borne du nombre de projets suivis par les références.
const MAX_CONFIGS = 50;

function tsc(args) {
  const run = spawnSync(process.execPath, [TSC, ...args], { cwd: CANDIDATE, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { args, code: run.status ?? -1, signal: run.signal ?? null, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

// Chemin d'une référence, relatif à /candidate : un dossier désigne son
// tsconfig.json.
function referencePath(fromConfig, path) {
  let absolute = join(CANDIDATE, dirname(fromConfig), path);
  if (existsSync(absolute) && statSync(absolute).isDirectory()) absolute = join(absolute, "tsconfig.json");
  return relative(CANDIDATE, absolute);
}

const configs = [];
const queue = ["tsconfig.json"];
while (queue.length > 0 && configs.length < MAX_CONFIGS) {
  const path = queue.shift();
  if (configs.some((config) => config.path === path)) continue;
  const showConfig = tsc(["--showConfig", "-p", path]);
  let references = [];
  try {
    references = JSON.parse(showConfig.stdout).references ?? [];
  } catch {
    // Configuration illisible : tsc le dira lui-même.
  }
  const paths = references.flatMap((reference) => (typeof reference?.path === "string" ? [referencePath(path, reference.path)] : []));
  configs.push({ path, references: paths, showConfig });
  queue.push(...paths);
}

const build = configs[0].references.length > 0;
const check = tsc(build ? ["-b", "--force", "--noEmit", "--pretty", "false", "--listFiles", "tsconfig.json"] : ["--noEmit", "--pretty", "false", "--listFiles", "-p", "tsconfig.json"]);
const version = tsc(["--version"]).stdout.trim();

writeFileSync("/out/run.json", `${JSON.stringify({ version, mode: build ? "build" : "project", configs, check }, null, 2)}\n`);
