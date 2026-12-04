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
// passe donc au conteneur, et les autres sont refusées dans le shell.
//
// Journal `stream-json`, relevé sur le journal du candidat d'essai (#126) :
// `system/init` porte `apiKeySource` (`none` avec le jeton d'abonnement) et
// `claude_code_version`. `apiKeySource` n'est pas documenté : la valeur du
// mode clé d'API, `ANTHROPIC_API_KEY`, n'a encore été relevée sur aucun
// journal ; une entreprise la confirme par sa sonde de session
// (docs/campagne-entreprise.md). Une valeur inconnue n'est celle d'aucun
// mode : panne du banc « access-mismatch », jamais un accès conforme.
//
// Limite d'usage : la page `errors` de la documentation donne « You've hit
// your session limit » et « You've hit your weekly limit », et la page
// `headless` dit qu'un échec pendant le run s'écrit comme résultat. Seule une
// ligne `result` en erreur (`is_error: true`) compte : le texte du résultat
// d'un run réussi est le dernier message de l'agent, qu'il écrit lui-même.
import { jsonLines, type Line } from "../../score/cost.ts";
import type { AccessMode, AgentAdapter, SessionReading } from "./adapter.ts";

const OAUTH_TOKEN = "CLAUDE_CODE_OAUTH_TOKEN";
const API_KEY = "ANTHROPIC_API_KEY";
const AUTH_TOKEN = "ANTHROPIC_AUTH_TOKEN";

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
  readSession,
};

// Adaptateurs connus, par outil.
export const ADAPTERS: ReadonlyMap<string, AgentAdapter> = new Map([[CLAUDE_CODE.tool, CLAUDE_CODE]]);
