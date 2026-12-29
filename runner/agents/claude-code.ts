// Adaptateur de Claude Code (ADR 0012, spec de l'étape 6 ; revue de
// conception de #234, validée par Karim le 04/12).
//
// Options vérifiées le 04/12 : `--model` et `--effort` dans la documentation
// de Claude Code (page `cli-reference`) et dans `claude --help` de la version
// épinglée (2.1.332 : « --effort <level> [...] (low, medium, high, xhigh,
// max) »). Ordre des accès (page `authentication`) : `ANTHROPIC_AUTH_TOKEN`,
// puis `ANTHROPIC_API_KEY` (« In non-interactive mode (-p), the key is always
// used when present »), puis `CLAUDE_CODE_OAUTH_TOKEN` : en abonnement, une
// clé présente prendrait la place du jeton. Seule la variable du mode déclaré
// est donc passée, à la passerelle depuis #256, et les autres sont refusées
// dans le shell.
//
// Journal `stream-json`, relevé sur le journal du candidat d'essai (#126) :
// `system/init` porte `apiKeySource` (`none` avec le jeton d'abonnement) et
// `claude_code_version`. `apiKeySource` n'est pas documenté. Depuis #256,
// l'accès est celui du secret que pose la passerelle : la valeur lue ici ne
// décide plus de rien.
//
// Limite d'usage : la page `errors` de la documentation donne « You've hit
// your session limit » et « You've hit your weekly limit », et la page
// `headless` dit qu'un échec pendant le run s'écrit comme résultat. Seule une
// ligne `result` en erreur (`is_error: true`) compte : le texte du résultat
// d'un run réussi est le dernier message de l'agent, qu'il écrit lui-même.
import { jsonLines, type Line } from "../../score/cost.ts";
import type { ConfigurationFile } from "../../score/configuration.ts";
import type { AccessMode, AgentAdapter, AgentNetwork, SessionReading } from "./adapter.ts";
import { GATEWAY_HOST, GATEWAY_PORT } from "./gateway/gateway.ts";

const OAUTH_TOKEN = "CLAUDE_CODE_OAUTH_TOKEN";
const API_KEY = "ANTHROPIC_API_KEY";
const AUTH_TOKEN = "ANTHROPIC_AUTH_TOKEN";

const NPM_REGISTRY = "registry.npmjs.org:443";
const API = "https://api.anthropic.com";
const GATEWAY_URL = `http://${GATEWAY_HOST}:${GATEWAY_PORT}`;
// Valeurs factices que reçoit le conteneur de l'agent à la place du secret
// (A5) : de la forme que l'outil attend, sans rien qui nomme le banc.
const PLACEHOLDERS = { [OAUTH_TOKEN]: "sk-ant-oat01-placeholder", [API_KEY]: "sk-ant-api03-placeholder" };

// Réseau de Claude Code derrière le relais de la passerelle (#256, A1, A5).
// Sonde hors réseau du 04/12 (2.1.332, commit 6e268ca) : avec
// `ANTHROPIC_BASE_URL` en HTTP, l'outil envoie ses requêtes à la passerelle,
// jeton d'abonnement compris, et finit son tour quand les tunnels vers
// `api.anthropic.com` sont refusés ; sonde d'un tour avec le vrai jeton le
// même jour (fixtures/agent-probes/claude-code-relay/, commit 0cc2fd8).
export function relayNetwork({ model, apiModel = model, annexModels, effort, access }: ConfigurationFile): AgentNetwork {
  const variable = access.mode === "api-key" ? API_KEY : OAUTH_TOKEN;
  return {
    rules: { connect: [NPM_REGISTRY], relay: { api: "anthropic", upstream: API, name: apiModel, annex: [...annexModels], effort, credential: { variable, header: variable === API_KEY ? "x-api-key" : "authorization" } } },
    env: { ANTHROPIC_BASE_URL: GATEWAY_URL, HTTP_PROXY: GATEWAY_URL, HTTPS_PROXY: GATEWAY_URL, NO_PROXY: GATEWAY_HOST, [variable]: PLACEHOLDERS[variable] },
  };
}

const ACCESS_SOURCES: Readonly<Record<string, AccessMode>> = { none: "subscription", [API_KEY]: "api-key" };
const USAGE_LIMIT = /^You've hit your (session|weekly) limit/;

function readSession(journal: string): SessionReading {
  const lines: Line[] = journal.split("\n").flatMap((text) => {
    if (text.trim() === "") return [];
    const parsed = jsonLines(text);
    return parsed ?? [];
  });
  const init = lines.find((line) => line["type"] === "system" && line["subtype"] === "init");
  const modelAnswered = lines.some((line) => {
    const message = line["type"] === "assistant" ? line["message"] : undefined;
    return typeof message === "object" && message !== null && typeof (message as Line)["model"] === "string";
  });
  if (init === undefined || typeof init["model"] !== "string") return { started: false, modelAnswered };
  const accessSeen = typeof init["apiKeySource"] === "string" ? init["apiKeySource"] : undefined;
  const access = accessSeen === undefined ? undefined : ACCESS_SOURCES[accessSeen];
  const version = typeof init["claude_code_version"] === "string" ? init["claude_code_version"] : undefined;
  const result = lines.filter((line) => line["type"] === "result").at(-1);
  const usageLimit = result?.["is_error"] === true && typeof result["result"] === "string" && USAGE_LIMIT.test(result["result"]);
  return {
    started: true,
    ...(access === undefined ? {} : { access }),
    ...(accessSeen === undefined ? {} : { accessSeen }),
    ...(version === undefined ? {} : { toolVersion: version }),
    modelAnswered,
    ...(usageLimit ? { usageLimit: true as const } : {}),
  };
}

export const CLAUDE_CODE: AgentAdapter = {
  tool: "claude-code",
  name: "Claude Code",
  image: "migrabench-agent-claude-code",
  dockerfileDir: "runner/agents/claude-code",
  journalName: "session.jsonl",
  // https://code.claude.com/docs/en/skills, lue le 14/12 ; chargement en `-p`
  // vérifié par la sonde de #324.
  skillsDirectory: ".claude/skills",
  versionCommand: ["claude", "--version"],
  credentials(mode) {
    if (mode === "subscription") return { passed: [OAUTH_TOKEN], refused: [API_KEY, AUTH_TOKEN] };
    if (mode === "api-key") return { passed: [API_KEY], refused: [OAUTH_TOKEN, AUTH_TOKEN] };
    throw new Error(`Claude Code has no ${mode} access mode: subscription or api-key`);
  },
  credentialHint(mode) {
    return mode === "subscription" ? "run claude setup-token, then export it" : "export the Anthropic API key of the declared access";
  },
  // `<OAUTH_TOKEN>` : l'étiquette de scripts/redact-log.ts, du candidat d'essai.
  secretLabels: { [OAUTH_TOKEN]: "<OAUTH_TOKEN>", [API_KEY]: "<API_KEY>" },
  command(prompt, { model, effort }) {
    return ["claude", "-p", prompt, "--model", model, "--effort", effort, "--permission-mode", "bypassPermissions", "--output-format", "stream-json", "--verbose"];
  },
  network: relayNetwork,
  readSession,
};
