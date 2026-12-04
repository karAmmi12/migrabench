// Relevés d'`agent-run` pour les tests du score (#233).
//
// FIXTURES CONSTRUITES : les formats `configuration/2`, `agent-run/1` et
// `interruption/1` sont définis par #233, et aucun fichier de ces formats n'a
// encore été produit par le banc. Ces relevés sont donc écrits ici, d'après
// les types de score/configuration.ts ; #234 les remplace par des copies des
// vrais relevés de son run de contrôle (revue de conception de #233, point I,
// validée par Karim le 04/12).
//
// Le journal, lui, est vrai : celui du candidat d'essai
// (fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl,
// Claude Code 2.1.332, #126).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import {
  AGENT_RUN_FORMAT,
  CONFIGURATION_FORMAT,
  type ConfigurationFile,
  type ConfigurationTree,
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

export const KIT: Kit = { prompt: cited(sha256("prompt")), brief: cited(sha256("brief")), copyDigest: cited(sha256("copy")) };

export function configurationFile(id: string, directory: string, campaign: string, lists: Partial<Pick<ConfigurationFile, "runs" | "substituted" | "interruptions">> = {}, overrides: Partial<ConfigurationFile> = {}): ConfigurationFile {
  return {
    format: CONFIGURATION_FORMAT,
    id,
    tool: "claude-code",
    framing: "without-framing",
    campaign,
    directory,
    model: "claude-sonnet-5-5",
    annexModels: [],
    effort: "high",
    access: { mode: "subscription", offer: "Claude Max" },
    kit: KIT,
    runs: [],
    substituted: [],
    interruptions: [],
    ...lists,
    ...overrides,
  };
}

export function agentRunText(configuration: string, candidate: string, { kit = KIT, stoppedAtCeiling = false, stoppedBy }: { kit?: Kit; stoppedAtCeiling?: boolean; stoppedBy?: string } = {}): string {
  return JSON.stringify({ format: AGENT_RUN_FORMAT, configuration, run: candidate.split("/").at(-1), kit, startedAt: "2026-12-10T08:00:00Z", endedAt: "2026-12-10T08:06:00Z", stoppedAtCeiling, ...(stoppedBy === undefined ? {} : { stoppedBy }) });
}

export interface StoppedRunSpec {
  name: string;
  stoppedAt: string;
  cause?: "interrupted" | "bench";
  journal?: string;
  // Motif et sortie du diagnostic, pour une panne du banc.
  bench?: { reason: string; diagnostic?: string };
  overrides?: Partial<InterruptionRecord>;
}

export function interruptionPath(configuration: string, name: string): string {
  return `${INTERRUPTIONS}${configuration}/${name}`;
}

export function interruptionFolder(configuration: string, { name, stoppedAt, cause = "interrupted", journal, bench, overrides = {} }: StoppedRunSpec): ConfigurationTree["interruptions"][number] {
  const files: Record<string, string> = {};
  if (journal !== undefined) files["session.jsonl"] = journal;
  if (bench?.diagnostic !== undefined) files["diagnostic.txt"] = bench.diagnostic;
  const record: InterruptionRecord = {
    format: INTERRUPTION_FORMAT,
    configuration,
    run: name,
    kit: KIT,
    startedAt: "2026-12-10T07:00:00Z",
    stoppedAt,
    cause,
    ...(cause === "interrupted" ? { signal: "SIGINT" } : {}),
    ...(bench === undefined ? {} : { bench: { reason: bench.reason, diagnostic: { file: "diagnostic.txt", digest: cited(sha256(bench.diagnostic ?? "")) } } }),
    ...(journal === undefined ? {} : { journal: { file: "session.jsonl", digest: cited(sha256(journal)) } }),
    ...overrides,
  } as InterruptionRecord;
  files[INTERRUPTION_FILE] = JSON.stringify(record);
  return { path: interruptionPath(configuration, name), files };
}

// Arbre d'une configuration : chaque run a son relevé d'agent-run et le vrai
// journal, sauf ceux que `provenance` remplace.
export function tree(id: string, candidates: readonly string[], { provenance = {}, interruptions = [] }: { provenance?: Record<string, { journal?: string; agentRun?: string }>; interruptions?: ConfigurationTree["interruptions"] } = {}): ConfigurationTree {
  return {
    candidateDirs: candidates,
    provenance: (candidate) => provenance[candidate] ?? { journal: TRIAL_JOURNAL, agentRun: agentRunText(id, candidate) },
    interruptions,
  };
}
