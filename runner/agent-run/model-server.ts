// Serveur de modèle d'un accès local (Ollama), pour agent-run (#236 ; revue de
// conception validée par Karim le 04/12). Fonctions pures, sur des réponses et
// des journaux déjà lus :
//
// - B4, B5, C5 : avant la pile, le modèle déclaré présent à son empreinte,
//   chargé seul et avec le contexte déclaré, le cloud d'Ollama coupé (ligne
//   « Ollama cloud disabled: true » de son journal, FAQ d'Ollama), et la
//   mémoire disponible exigée : sinon refus, sans relevé ;
// - C2, C3 : pendant le run, le serveur muet avant toute réponse
//   (indisponible) ou tombé après (perdu), lus dans le journal de la
//   passerelle.
import { served } from "../../score/session-models.ts";
import type { LocalModel } from "../../score/configuration.ts";
import { jsonLines, type Line } from "../../score/cost.ts";

export const OLLAMA_URL_VARIABLE = "MIGRABENCH_OLLAMA_URL";
export const OLLAMA_LOG_VARIABLE = "MIGRABENCH_OLLAMA_LOG";
export const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
// La dernière ligne de ce réglage fait foi : le journal peut en porter
// plusieurs démarrages.
const CLOUD_SETTING = "Ollama cloud disabled: ";
const cloudOff = (log: string) => log.slice(log.lastIndexOf(CLOUD_SETTING)).startsWith(`${CLOUD_SETTING}true`);

export interface ModelServerFacts {
  version: string;
  // `/api/tags`.
  models: { name: string; digest: string }[];
  // `/api/ps`.
  loaded: { name: string; digest: string; context_length?: number; size?: number; size_vram?: number }[];
  // Journal du serveur, s'il est donné et lisible.
  log?: string | undefined;
  availableMemoryBytes: number;
}

export function modelServerProblems(model: string, declared: LocalModel, facts: ModelServerFacts): string[] {
  const problems: string[] = [];
  const present = facts.models.find(({ name }) => name === model);
  if (present === undefined) problems.push(`Model ${model} is not on the model server: ollama pull ${model} (agent-run never pulls)`);
  else if (`sha256:${present.digest}` !== declared.digest) problems.push(`Model ${model} has digest sha256:${present.digest}, where the configuration declares ${declared.digest}`);
  const others = facts.loaded.filter(({ name }) => name !== model).map(({ name }) => name);
  if (others.length > 0) problems.push(`Other models are loaded, stop them (ollama stop): ${others.join(", ")}`);
  const loaded = facts.loaded.find(({ name }) => name === model);
  if (loaded === undefined) problems.push(`Model ${model} is not loaded`);
  else if (loaded.context_length !== declared.contextLength) problems.push(`Model ${model} is loaded with context ${String(loaded.context_length)}, where the configuration declares ${declared.contextLength}: start Ollama with OLLAMA_CONTEXT_LENGTH=${declared.contextLength}`);
  if (facts.log === undefined) problems.push(`${OLLAMA_LOG_VARIABLE} does not name a readable log of the model server`);
  else if (!facts.log.includes(CLOUD_SETTING) || !cloudOff(facts.log)) problems.push(`The log of the model server does not show "${CLOUD_SETTING}true" at its last start: start Ollama with OLLAMA_NO_CLOUD=1`);
  if (facts.availableMemoryBytes < declared.minAvailableMemoryBytes) problems.push(`Available memory is ${facts.availableMemoryBytes} bytes with the Docker VM awake and the model loaded, where the configuration requires ${declared.minAvailableMemoryBytes}`);
  return problems;
}

const failing = (request: Line) => request["upstreamError"] !== undefined || (typeof request["status"] === "number" && request["status"] >= 500);

export function modelRequests(gateway: string): Line[] {
  return gateway
    .split("\n")
    .flatMap((line) => jsonLines(line) ?? [])
    .filter((line) => line["kind"] === "request" && line["path"] === "/v1/responses");
}

export function serverFailure(gateway: string, exitCode: number): "unavailable" | "lost" | undefined {
  const requests = modelRequests(gateway);
  if (served(requests).length === 0) return requests.some(failing) ? "unavailable" : undefined;
  const last = requests.at(-1) as Line;
  return failing(last) && exitCode !== 0 ? "lost" : undefined;
}

// Mémoire disponible d'après `vm_stat` (macOS) : pages libres, inactives,
// spéculatives et purgeables. `os.freemem` n'y compte que les pages libres.
export function availableMemoryOf(vmStat: string): number {
  const size = /page size of (\d+) bytes/.exec(vmStat)?.[1];
  const pages = (name: string) => new RegExp(`^Pages ${name}:\\s+(\\d+)\\.`, "m").exec(vmStat)?.[1];
  const counts = ["free", "inactive", "speculative", "purgeable"].map(pages);
  if (size === undefined || counts.some((count) => count === undefined)) throw new Error(`The output of vm_stat is not read: ${vmStat.slice(0, 200)}`);
  return counts.reduce((sum, count) => sum + Number(count), 0) * Number(size);
}

// Le serveur de modèle est sur la machine : les contrôles et la passerelle
// doivent viser le même.
export function serverUrlProblem(url: string | undefined): string | undefined {
  if (url === undefined || url === "") return undefined;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return `${OLLAMA_URL_VARIABLE} is not an address: ${url}`;
  }
  return ["127.0.0.1", "localhost", "[::1]"].includes(host) ? undefined : `${OLLAMA_URL_VARIABLE} ${url} is not on this machine: the gateway reaches the model server of this machine only`;
}
