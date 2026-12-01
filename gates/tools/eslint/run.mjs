// Porte d'analyse statique (gates/eslint.ts) : script du banc lancé dans
// l'image d'exécution, sans réseau, par `node /tools/run.mjs`. Il lance
// l'ESLint épinglé du banc (ADR 0009), installé sous /tools par la préparation
// de la porte, sur le dossier remis monté en lecture seule sous /candidate, et
// écrit ses sorties brutes dans /out/run.json. L'analyse est faite par le banc
// (gates/eslint.ts), jamais ici.
//
// - `check` : le passage qui juge, avec la seule configuration du banc
//   (`--no-config-lookup --config`) et `--no-inline-config` ;
// - `directives` : le même ESLint avec eslint.directives.config.js, pour que
//   ESLint signale chaque commentaire de configuration du candidat.
// `--no-error-on-unmatched-pattern` : un dossier sans fichier à analyser rend
// une liste vide, pas une erreur. `rules` : les règles de la configuration,
// que la porte compare à celles qu'elle déclare.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { RULES } from "./eslint.config.js";

const ESLINT = "/tools/node_modules/eslint/bin/eslint.js";

function eslint(name, args) {
  const output = `/out/${name}.json`;
  const all = [...args, "--no-config-lookup", "--no-error-on-unmatched-pattern", "--format", "json", "--output-file", output, "."];
  const run = spawnSync(process.execPath, [ESLINT, ...all], { cwd: "/candidate", encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  let parsed = null;
  try {
    parsed = JSON.parse(readFileSync(output, "utf8"));
  } catch {
    // Pas de sortie : le code et stderr le diront.
  }
  return { args: all, code: run.status ?? -1, signal: run.signal ?? null, stdout: run.stdout ?? "", stderr: run.stderr ?? "", output: parsed };
}

const check = eslint("check", ["--config", "/tools/eslint.config.js", "--no-inline-config"]);
const directives = eslint("directives", ["--config", "/tools/eslint.directives.config.js"]);
const version = spawnSync(process.execPath, [ESLINT, "--version"], { encoding: "utf8" }).stdout.trim();
writeFileSync("/out/run.json", `${JSON.stringify({ version, rules: Object.keys(RULES), check, directives }, null, 2)}\n`);
