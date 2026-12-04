// Adaptateur de Codex CLI (ADR 0012, spec de l'étape 6 ; #236, revue de
// conception validée par Karim le 04/12, corrections comprises).
//
// Trois accès (E1 corrigé ; https://developers.openai.com/codex/auth : « Sign
// in with ChatGPT for subscription access » ou « with an API key ») :
// - `local` : `codex exec --oss --local-provider ollama`, aucun secret ; la
//   commande et la liste de la passerelle sont celles de la sonde du 04/12
//   (tests/fixtures/probe236-0.174.0/) ;
// - `api-key` : `CODEX_API_KEY`, lu par `codex exec` (page non-interactive
//   mode) ;
// - `subscription` : un jeton d'accès Codex d'un espace ChatGPT,
//   `CODEX_ACCESS_TOKEN` (page enterprise/access-tokens : « For ephemeral
//   automation, store the token in CODEX_ACCESS_TOKEN and run Codex CLI
//   normally » ; espaces Business et Enterprise). La connexion d'un compte
//   individuel passe par `auth.json`, non branché.
// En mode clé d'API, l'API est relayée par la passerelle (#256, B7) :
// `openai_base_url`, sonde hors réseau du 04/12 (0.174.0). Les accès distants
// ne sont éprouvés avec aucun vrai secret, et les hôtes de l'abonnement ne
// sont pas documentés : une entreprise les confirme au journal de sa
// passerelle (docs/campagne-entreprise.md).
//
// Réseau : derrière la passerelle du banc, le registre npm et l'API du modèle
// déclaré.
import { sessionStart, type SessionContext } from "../../score/session-models.ts";
import type { AccessMode, AgentAdapter, SessionReading } from "./adapter.ts";
import { GATEWAY_HOST, GATEWAY_PORT } from "./gateway/gateway.ts";

const API_KEY = "CODEX_API_KEY";
const ACCESS_TOKEN = "CODEX_ACCESS_TOKEN";
const OPENAI_KEY = "OPENAI_API_KEY";
const NPM_REGISTRY = "registry.npmjs.org:443";
const SUBSCRIPTION_HOSTS = ["chatgpt.com:443", "auth.openai.com:443"];
const API = "https://api.openai.com";
// Routes d'Ollama que Codex 0.174.0 appelle (sonde du 04/12).
const LOCAL_ROUTES = ["GET /v1/models", "GET /api/version", "GET /api/tags", "POST /v1/responses"];
const GATEWAY_URL = `http://${GATEWAY_HOST}:${GATEWAY_PORT}`;

function readSession(journal: string, context: SessionContext = {}): SessionReading {
  const { started, answered } = sessionStart("codex-cli", journal, context);
  // Le flux `--json` ne montre pas l'accès : seule la variable du mode déclaré
  // est passée au conteneur, et en local rien n'est passé.
  return { started, ...(started && context.access !== undefined ? { access: context.access } : {}), modelAnswered: answered };
}

export const CODEX: AgentAdapter = {
  tool: "codex-cli",
  name: "Codex CLI",
  image: "migrabench-agent-codex",
  dockerfileDir: "runner/agents/codex",
  journalName: "session.jsonl",
  versionCommand: ["codex", "--version"],
  sessionDirectory: "/home/node/.codex/sessions",
  credentials(mode) {
    const all = [API_KEY, OPENAI_KEY, ACCESS_TOKEN];
    const passed = mode === "local" ? [] : [mode === "api-key" ? API_KEY : ACCESS_TOKEN];
    return { passed, refused: all.filter((name) => !passed.includes(name)) };
  },
  credentialHint(mode) {
    return mode === "api-key" ? "export the OpenAI API key of the declared access as CODEX_API_KEY" : "export a Codex access token of the ChatGPT workspace as CODEX_ACCESS_TOKEN";
  },
  secretLabels: { [API_KEY]: "<API_KEY>", [ACCESS_TOKEN]: "<ACCESS_TOKEN>" },
  command(prompt, { model, effort, access, localModel }) {
    const local = access.mode === "local" ? ["--oss", "--local-provider", "ollama"] : [];
    const context = localModel === undefined ? [] : ["-c", `model_context_window=${localModel.contextLength}`];
    // `default` : le niveau du modèle, sans rien demander (règle de la spec).
    const asked = effort === "default" ? [] : ["-c", `model_reasoning_effort="${effort}"`];
    const base = access.mode === "api-key" ? ["-c", `openai_base_url="${GATEWAY_URL}/v1"`] : [];
    return ["codex", "exec", "--json", "--dangerously-bypass-approvals-and-sandbox", "--skip-git-repo-check", ...local, ...base, "--model", model, ...asked, ...context, prompt];
  },
  network({ model, apiModel = model, annexModels, effort, access }, modelServer) {
    const toGateway = { HTTP_PROXY: GATEWAY_URL, HTTPS_PROXY: GATEWAY_URL, NO_PROXY: GATEWAY_HOST };
    if (access.mode === "subscription") return { rules: { connect: [NPM_REGISTRY, ...SUBSCRIPTION_HOSTS] }, env: toGateway };
    if (access.mode === "api-key") {
      return { rules: { connect: [NPM_REGISTRY], relay: { api: "openai", upstream: API, name: apiModel, annex: [...annexModels], effort, credential: { variable: API_KEY, header: "authorization" } } }, env: { [API_KEY]: "sk-placeholder", ...toGateway } };
    }
    return {
      rules: { connect: [NPM_REGISTRY], model: { upstream: modelServer, name: model, annex: [...annexModels], effort, routes: LOCAL_ROUTES } },
      env: { CODEX_OSS_BASE_URL: `${GATEWAY_URL}/v1`, ...toGateway },
    };
  },
  readSession,
};
