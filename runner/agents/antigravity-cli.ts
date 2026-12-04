// Adaptateur d'Antigravity CLI (ADR 0012, spec de l'étape 6 ; revue de
// conception de #235, validée par Karim le 04/12 avec ses corrections).
//
// Options relevées le 04/12 dans la documentation (antigravity.google, pages
// `docs/cli/headless`, `docs/cli/reference`, `docs/install`) et dans
// `agy --help` (1.5.21) : `-p`, `--model`, `--effort` (low à max),
// `--dangerously-skip-permissions`, `--output-format stream-json`,
// `--log-file`, `--settings` (« Settings for this session only, never
// saved »).
//
// Accès (B3) : la clé d'API seule, `GEMINI_API_KEY` **et** `modelProvider:
// "gemini"` (« Only setting a GEMINI_API_KEY environment variable on its own
// has no effect », page `docs/install`). Une entreprise passe par une clé
// payante : c'est le même mode, avec une autre facturation. L'abonnement
// n'est pas pris en charge : connexion interactive et trousseau du système,
// impossibles dans le conteneur (même page). `AGY_ADC_AUTH` et
// `GOOGLE_GEMINI_BASE_URL` changeraient l'accès ou la destination : refusées.
//
// Permissions (A3) : en mode `auto`, une action refusée par l'outil « exits 0,
// and prints a notice to stderr » ; l'agent serait bridé par un classifieur
// que Claude Code n'a pas. L'isolement est celui du conteneur.
//
// Journal de l'outil (C2, correction de Karim) : écrit hors de portée de
// l'agent. `agy` et les commandes qu'il lance ont le même utilisateur : un
// fichier où `agy` écrit, l'agent peut le réécrire. Le journal passe donc par
// la sortie d'erreur, capturée par l'hôte hors du conteneur ; l'agent peut au
// plus y ajouter des lignes.
//
// Flux `stream-json` (page `docs/cli/headless`) : une ligne par événement,
// nommé par `event` (`init`, `step_update`, `result`). Il ne porte ni l'accès
// ni la version de l'outil : l'accès reste non relevé (B2), donc refusé par
// `classify` tant que le journal de l'outil ou la passerelle ne le donne pas.
// Erreur de quota (D2) : `429 RESOURCE_EXHAUSTED` (aistudio.google.com,
// `docs/rate-limits`), lue seulement dans `error` d'un résultat en erreur,
// jamais dans la réponse de l'agent.
import { jsonLines, type Line } from "../../score/cost.ts";
import type { AgentAdapter, SessionReading } from "./adapter.ts";

const API_KEY = "GEMINI_API_KEY";
const ADC = "AGY_ADC_AUTH";
const BASE_URL = "GOOGLE_GEMINI_BASE_URL";

const QUOTA = /\b429\b|RESOURCE_EXHAUSTED/;
const SETTINGS = { modelProvider: "gemini", enableTerminalSandbox: false };

function payload(line: Line, name: string): Line | undefined {
  const value = line["event"] === name ? line[name] : undefined;
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Line) : undefined;
}

function readSession(journal: string): SessionReading {
  // Ligne à ligne : une ligne illisible ne cache pas les autres.
  const lines = journal.split("\n").flatMap((text) => (text.trim() === "" ? [] : (jsonLines(text) ?? [])));
  const started = lines.some((line) => payload(line, "init") !== undefined);
  const modelAnswered = lines.some((line) => {
    const step = payload(line, "step_update");
    return step?.["step_type"] === "agent_response" && step["state"] === "DONE";
  });
  if (!started) return { started: false, modelAnswered };
  const result = lines.flatMap((line): Line[] => {
    const found = payload(line, "result");
    return found === undefined ? [] : [found];
  }).at(-1);
  const error = result?.["status"] === "ERROR" ? result["error"] : undefined;
  const usageLimit = typeof error === "string" && QUOTA.test(error);
  return { started: true, modelAnswered, ...(usageLimit ? { usageLimit: true as const } : {}) };
}

export const ANTIGRAVITY_CLI: AgentAdapter = {
  tool: "antigravity-cli",
  name: "Antigravity CLI",
  image: "migrabench-agent-antigravity-cli",
  dockerfileDir: "runner/agents/antigravity-cli",
  journalName: "session.jsonl",
  versionCommand: ["agy", "--version"],
  credentials(mode) {
    if (mode === "api-key") return { passed: [API_KEY], refused: [ADC, BASE_URL] };
    if (mode === "subscription") throw new Error("Antigravity CLI subscription is not supported: interactive sign-in and keyring, impossible in the container (antigravity.google/docs/install)");
    throw new Error(`Antigravity CLI has no ${mode} access mode: api-key`);
  },
  credentialHint() {
    return "export the Gemini API key of the declared access (AI Studio)";
  },
  secretLabels: { [API_KEY]: "<API_KEY>" },
  command(prompt, { model, effort }) {
    return ["agy", "-p", prompt, "--model", model, "--effort", effort, "--dangerously-skip-permissions", "--output-format", "stream-json", "--log-file", "/dev/stderr", "--settings", JSON.stringify(SETTINGS)];
  },
  readSession,
};
