// Adaptateur d'Antigravity CLI (ADR 0012, spec de l'étape 6 ; revue de
// conception de #235, validée par Karim le 04/12 avec ses corrections).
//
// Options relevées le 04/12 dans la documentation (antigravity.google, pages
// `docs/cli/headless`, `docs/cli/reference`, `docs/install`) et dans
// `agy --help` de l'image (1.5.24) : `-p`, `--model`, `--effort` (low à max),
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
// ni la version de l'outil. L'accès se lit dans le journal de l'outil (B2) :
// « ChainedAuth: authenticated via gemini_api_key (effective:
// gemini_api_key) », relevé par la sonde hors réseau
// (fixtures/agent-probes/antigravity-cli/). La première ligne fait foi : elle
// précède le travail de l'agent, qui ne peut qu'ajouter des lignes au flux.
// Depuis #256, l'accès est celui du secret que pose la passerelle : cette
// lecture n'est plus qu'un témoin.
// Erreur de quota (D2) : `429 RESOURCE_EXHAUSTED` (aistudio.google.com,
// `docs/rate-limits`), lue seulement dans `error` d'un résultat en erreur,
// jamais dans la réponse de l'agent ni dans le journal de l'outil, où l'agent
// peut ajouter des lignes et provoquer une relance hors budget. Le statut
// `RESOURCE_EXHAUSTED` est exigé : « 429 » seul peut être un autre nombre.
import { jsonLines, type Line } from "../../score/cost.ts";
import type { ConfigurationFile } from "../../score/configuration.ts";
import type { SessionContext } from "../../score/session-models.ts";
import type { AccessMode, AgentAdapter, AgentNetwork, SessionReading } from "./adapter.ts";
import { GATEWAY_HOST, GATEWAY_PORT } from "./gateway/gateway.ts";

const API_KEY = "GEMINI_API_KEY";
const ADC = "AGY_ADC_AUTH";
const BASE_URL = "GOOGLE_GEMINI_BASE_URL";

const AUTHENTICATED = /ChainedAuth: authenticated via \S+ \(effective: ([^)\s]+)\)/;
const ACCESS_METHODS: Readonly<Record<string, AccessMode>> = { gemini_api_key: "api-key" };
// Version que l'outil écrit dans son journal au démarrage (« Language server
// version: 1.5.24 », tool.log des cinq runs de décembre). La première ligne
// fait foi, comme pour l'accès (#312, cas 5).
const SESSION_VERSION = /server\.go:\d+\] Language server version: (\S+)/;
const QUOTA = /RESOURCE_EXHAUSTED/;
const NPM_REGISTRY = "registry.npmjs.org:443";
const API = "https://generativelanguage.googleapis.com";
const GATEWAY_URL = `http://${GATEWAY_HOST}:${GATEWAY_PORT}`;

// Réseau d'Antigravity CLI derrière le relais de la passerelle (#256, A1, A5).
// Sondes hors réseau du 04/12 : avec `GOOGLE_GEMINI_BASE_URL` en HTTP, l'outil
// envoie ses requêtes à la passerelle et finit quand
// `play.googleapis.com` est refusé. La variable reste refusée dans le shell :
// seul le banc la pose, dans le conteneur.
function network({ model, apiModel = model, annexModels, effort }: ConfigurationFile): AgentNetwork {
  return {
    rules: { connect: [NPM_REGISTRY], relay: { api: "gemini", upstream: API, name: apiModel, annex: [...annexModels], effort, credential: { variable: API_KEY, header: "x-goog-api-key" } } },
    env: { [BASE_URL]: GATEWAY_URL, HTTP_PROXY: GATEWAY_URL, HTTPS_PROXY: GATEWAY_URL, NO_PROXY: GATEWAY_HOST, [API_KEY]: "placeholder-api-key" },
  };
}
const SETTINGS = { modelProvider: "gemini", enableTerminalSandbox: false };

// Modèle personnalisé (G7 de #237, validée par Karim le 05/12) : Gemini 3.5
// Flash Lite n'est pas dans la liste d'Antigravity CLI 1.5.24. La page
// https://antigravity.google/docs/settings, section « customModelsConfig and
// gcp », lue le 05/12, donne « a `modelName` in the form
// `gemini-api://<base_url>/models/<model>` » sous `customModels` ; l'outil
// refuse cette forme (« invalid value »). La forme acceptée, trouvée dans le
// binaire (`customModels[%s]: modelName is required`) et prouvée par la sonde
// hors réseau versionnée (fixtures/agent-probes/antigravity-cli/
// flash-lite-offline-20261206/), est une table nommée dont `modelName` n'a pas
// d'adresse de base : l'appel part vers `/v1beta/models/<apiModel>`. Sans
// `--effort`, l'outil envoie `thinkingBudget: -1`, que la passerelle refuse :
// l'effort est toujours passé.
function settings({ model, apiModel = model, customModel }: ConfigurationFile): object {
  if (customModel !== true) return SETTINGS;
  return { ...SETTINGS, customModelsConfig: { customModels: { [model]: { modelName: `gemini-api://${apiModel}`, label: model } } } };
}

function payload(line: Line, name: string): Line | undefined {
  const value = line["event"] === name ? line[name] : undefined;
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Line) : undefined;
}

function readSession(journal: string, context: SessionContext = {}): SessionReading {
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
  const accessSeen = AUTHENTICATED.exec(context.toolLog ?? "")?.[1];
  const access = accessSeen === undefined ? undefined : ACCESS_METHODS[accessSeen];
  const version = SESSION_VERSION.exec(context.toolLog ?? "")?.[1];
  return {
    started: true,
    ...(access === undefined ? {} : { access }),
    ...(accessSeen === undefined ? {} : { accessSeen }),
    ...(version === undefined ? {} : { toolVersion: version }),
    modelAnswered,
    ...(usageLimit ? { usageLimit: true as const } : {}),
  };
}

export const ANTIGRAVITY_CLI: AgentAdapter = {
  tool: "antigravity-cli",
  name: "Antigravity CLI",
  image: "migrabench-agent-antigravity-cli",
  dockerfileDir: "runner/agents/antigravity-cli",
  journalName: "session.jsonl",
  // https://antigravity.google/docs/skills, lue le 14/12 ; chargement en `-p`
  // vérifié par la sonde de #324.
  skillsDirectory: ".agents/skills",
  toolLog: "tool.log",
  needsApiModel: true,
  canDeclareCustomModel: true,
  network,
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
  command(prompt, configuration) {
    const { model, effort } = configuration;
    return ["agy", "-p", prompt, "--model", model, "--effort", effort, "--dangerously-skip-permissions", "--output-format", "stream-json", "--log-file", "/dev/stderr", "--settings", JSON.stringify(settings(configuration))];
  },
  readSession,
};
