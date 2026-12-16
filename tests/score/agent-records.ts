// Relevés d'`agent-run` pour les tests du score (#233, #234).
//
// COPIES DE VRAIS RELEVÉS (point I de la revue de conception de #233 ; D6 de
// celle de #234, validées par Karim le 04/12). Les trois runs de contrôle de
// #234, lancés par Karim le 04/12 sur fixtures/control-runs/
// claude-code-development.json et le kit fixtures/trial-kit/ :
// - `agent-run/1` : 20261204T134901Z/provenance/agent-run.json, commit
//   c5abc7c, au commit du banc 6620e5e (run complet, « run ») ;
// - `interruption/1`, interruption : interruptions/20261204T140211Z/, commit
//   037c262 (Ctrl+C, SIGINT) ;
// - `interruption/1`, panne du banc : interruptions/20261204T140441Z/,
//   commit be086d9 (verrou du banc supprimé, bench-lock-lost) ;
// - `configuration/2` : fixtures/control-runs/claude-code-development.json,
//   la déclaration réelle du run de contrôle (en mode contrôle, agent-run
//   n'écrit pas ses listes : les listes de runs restent posées par chaque
//   test).
// Chaque fonction part de la copie et ne change que les champs que le test
// regarde (configuration, run, heures, cause, listes), en recalculant les
// empreintes des fichiers qu'elle change. Le témoin `docker-unresponsive`
// est dérivé du relevé « bench » réel, motif et diagnostic changés.
//
// #256 : aucun relevé réel d'un run au relais n'existe encore. Le champ
// `gateway` ajouté à la copie, et l'association du journal de la sonde du
// relais au journal du candidat d'essai, sont CONSTRUITS ; le run de contrôle
// rejoué en donnera de vrais.
//
// `campaign/2` reste construit (score-variants.ts) : aucun fichier de ce
// format n'existe avant la phase D (S7, #239).
//
// Le journal des runs est celui du candidat d'essai
// (fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl,
// Claude Code 2.1.332, #126) ; ceux des runs de contrôle sont lus par
// CONTROL_JOURNAL et INTERRUPTED_JOURNAL.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../../shared/digest.ts";
import { RELAY_LOG } from "./relay-fixtures.ts";
import { ROOT } from "../../shared/root.ts";
import {
  AGENT_RUN_FORMAT,
  type ConfigurationFile,
  type ConfigurationTree,
  type FramingFiles,
  type FramingKit,
  framingKitOf,
  INTERRUPTION_FILE,
  INTERRUPTION_FORMAT,
  INTERRUPTIONS,
  type InterruptionRecord,
  type Kit,
} from "../../score/configuration.ts";

export const TRIAL_JOURNAL = readFileSync(join(ROOT, "fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl"), "utf8");

// Journal dont le modèle de la session et du fil principal est remplacé :
// le témoin « modèle substitué ».
export function substitutedJournal(model = "claude-haiku-5-5"): string {
  return TRIAL_JOURNAL.split("\n")
    .map((text) => {
      if (text.trim() === "") return text;
      const line = JSON.parse(text) as Record<string, unknown>;
      if (line["type"] === "system" && line["subtype"] === "init") line["model"] = model;
      if (line["type"] === "assistant") (line["message"] as Record<string, unknown>)["model"] = model;
      return JSON.stringify(line);
    })
    .join("\n");
}

const CONTROL = "fixtures/control-runs/claude-code-development";
const real = (path: string) => readFileSync(join(ROOT, CONTROL, path), "utf8");
const REAL_CONFIGURATION = JSON.parse(readFileSync(join(ROOT, `${CONTROL}.json`), "utf8")) as ConfigurationFile;
const REAL_AGENT_RUN = JSON.parse(real("20261204T134901Z/provenance/agent-run.json")) as Record<string, unknown>;
const REAL_INTERRUPTION = JSON.parse(real(`interruptions/20261204T140211Z/${INTERRUPTION_FILE}`)) as InterruptionRecord & Record<string, unknown>;
const REAL_BENCH = JSON.parse(real(`interruptions/20261204T140441Z/${INTERRUPTION_FILE}`)) as InterruptionRecord & Record<string, unknown>;
// Journaux expurgés des runs de contrôle : le run complet, et le journal
// partiel de l'interruption.
export const CONTROL_JOURNAL = real("20261204T134901Z/provenance/session.jsonl");
export const INTERRUPTED_JOURNAL = real("interruptions/20261204T140211Z/session.jsonl");
export const BENCH_DIAGNOSTIC = real("interruptions/20261204T140441Z/diagnostic.txt");

// Kit réel des runs de contrôle.
export const KIT: Kit = REAL_CONFIGURATION.kit;

export function configurationFile(id: string, directory: string, campaign: string, lists: Partial<Pick<ConfigurationFile, "runs" | "substituted" | "interruptions">> = {}, overrides: Partial<ConfigurationFile> = {}): ConfigurationFile {
  return { ...REAL_CONFIGURATION, id, directory, campaign, ...lists, ...overrides };
}

// VM de Docker relevée le 04/12 sur la machine de campagne (`docker info`,
// `docker version`), au format qu'agent-run écrit depuis #250. Le vrai relevé
// de #234 ne l'a pas encore : un test qui la veut l'ajoute, et le dit. Le
// prochain run de contrôle (#237) en donnera une vraie copie.
export const DOCKER_VM_OF_04_12 = { vmMemoryBytes: 8216887296, desktop: "Docker Desktop 4.55.0 (213807)" };

// Fichiers d'un kit de cadrage d'exemple, par leur sha256 : les vrais skills
// n'existent pas encore (S4, #313). Une configuration cadrée le déclare et ses
// relevés le répètent (#310).
export const FRAMING_FILES: FramingFiles = {
  skills: { "struts-inventory": { "SKILL.md": cited(sha256("inventaire")) }, "screen-migration": { "SKILL.md": cited(sha256("migration")) } },
  notice: cited(sha256("pile")),
  providedStack: { "prompts/framing/provided-stack.json": cited(sha256("description")), "runner/provided-stack/stack.ts": cited(sha256("code")) },
};
export const FRAMING_KIT: FramingKit = framingKitOf(FRAMING_FILES);

export function agentRunText(configuration: string, candidate: string, { kit = KIT, framingKit, stoppedAtCeiling = false, stoppedBy, docker, gateway = RELAY_LOG }: { kit?: Kit; framingKit?: FramingKit; stoppedAtCeiling?: boolean; stoppedBy?: string; docker?: typeof DOCKER_VM_OF_04_12; gateway?: string } = {}): string {
  const { stoppedBy: _, ...record } = REAL_AGENT_RUN;
  if (record["format"] !== AGENT_RUN_FORMAT) throw new Error("The real agent-run record is not in format agent-run/1");
  // #256 : un run au relais cite le journal de la passerelle, au format
  // qu'agent-run écrit ; le journal est celui de la sonde du relais.
  return JSON.stringify({ ...record, gateway: { file: "gateway.jsonl", digest: cited(sha256(gateway)) }, configuration, run: candidate.split("/").at(-1), kit, ...(framingKit === undefined ? {} : { framingKit }), stoppedAtCeiling, ...(stoppedBy === undefined ? {} : { stoppedBy }), ...(docker === undefined ? {} : { docker }) });
}

export interface StoppedRunSpec {
  name: string;
  stoppedAt: string;
  cause?: "interrupted" | "bench";
  journal?: string;
  // Motif et sortie du diagnostic, pour une panne du banc.
  bench?: { reason: string; diagnostic?: string };
  // Journal de la passerelle du relevé (#256).
  gateway?: string;
  overrides?: Partial<InterruptionRecord>;
}

export function interruptionPath(configuration: string, name: string): string {
  return `${INTERRUPTIONS}${configuration}/${name}`;
}

export function interruptionFolder(configuration: string, { name, stoppedAt, cause = "interrupted", journal, bench, gateway, overrides = {} }: StoppedRunSpec): ConfigurationTree["interruptions"][number] {
  const files: Record<string, string> = {};
  if (journal !== undefined) files["session.jsonl"] = journal;
  if (bench?.diagnostic !== undefined) files["diagnostic.txt"] = bench.diagnostic;
  // La copie du relevé de cette cause, sans son journal ni son diagnostic,
  // que le test redonne.
  const { journal: _journal, bench: _bench, signal: _signal, ...copy } = cause === "bench" ? REAL_BENCH : REAL_INTERRUPTION;
  if (copy.format !== INTERRUPTION_FORMAT) throw new Error("The real interruption record is not in format interruption/1");
  const record = {
    ...copy,
    configuration,
    run: name,
    kit: KIT,
    startedAt: "2026-12-10T07:00:00Z",
    stoppedAt,
    cause,
    ...(cause === "interrupted" ? { signal: REAL_INTERRUPTION.signal } : {}),
    ...(bench === undefined ? {} : { bench: { reason: bench.reason, diagnostic: { file: "diagnostic.txt", digest: cited(sha256(bench.diagnostic ?? "")) } } }),
    ...(journal === undefined ? {} : { journal: { file: "session.jsonl", digest: cited(sha256(journal)) } }),
    ...(gateway === undefined ? {} : { gateway: { file: "gateway.jsonl", digest: cited(sha256(gateway)) } }),
    ...overrides,
  } as InterruptionRecord;
  if (gateway !== undefined) files["gateway.jsonl"] = gateway;
  files[INTERRUPTION_FILE] = JSON.stringify(record);
  return { path: interruptionPath(configuration, name), files };
}

// Arbre d'une configuration : chaque run a son relevé d'agent-run et le vrai
// journal, sauf ceux que `provenance` remplace.
// Une configuration cadrée (`framed`) : ses relevés répètent FRAMING_KIT, et
// l'arbre porte FRAMING_FILES.
export function tree(id: string, candidates: readonly string[], { provenance = {}, interruptions = [], framed = false }: { provenance?: Record<string, { journal?: string; agentRun?: string; gateway?: string }>; interruptions?: ConfigurationTree["interruptions"]; framed?: boolean } = {}): ConfigurationTree {
  return {
    candidateDirs: candidates,
    provenance: (candidate) => (provenance[candidate] === undefined ? { journal: TRIAL_JOURNAL, agentRun: agentRunText(id, candidate, framed ? { framingKit: FRAMING_KIT } : {}), gateway: RELAY_LOG } : { gateway: RELAY_LOG, ...provenance[candidate] }),
    interruptions,
    ...(framed ? { framing: FRAMING_FILES } : {}),
  };
}
