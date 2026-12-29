// Contrôles d'agent-run avant de toucher à la pile (spec de l'étape 6, étapes
// 0 et 1 ; revue de conception de #234, validée par Karim le 04/12). Fonctions
// pures, sur des faits déjà relevés : chacune rend la liste de ses refus.
import type { ConfigurationFile, Kit } from "../../score/configuration.ts";
import type { AgentAdapter } from "../agents/adapter.ts";
import { CAMPAIGN_ACCOUNT_VARIABLE, campaignAccountsProblem, MALFORMED_ACCOUNTS } from "../../shared/campaign-accounts.ts";

// Label de l'image : empreinte du Dockerfile dont elle est construite (A3).
export const DOCKERFILE_LABEL = "org.migrabench.dockerfile";

export interface PrerequisiteFacts {
  env: Readonly<Record<string, string | undefined>>;
  image: { present: boolean; dockerfileDigest?: string };
  dockerfileDigest: string;
}

// Étape 0 : tout ce qui manque, en une fois.
export function prerequisiteProblems(adapter: AgentAdapter, configuration: ConfigurationFile, facts: PrerequisiteFacts): string[] {
  if (configuration.tool !== adapter.tool) return [`Configuration ${configuration.id} declares tool ${configuration.tool}, where the adapter is ${adapter.tool}`];
  const problems: string[] = [];
  const mode = configuration.access.mode;
  if (configuration.customModel === true && adapter.canDeclareCustomModel !== true) problems.push(`Configuration ${configuration.id} declares a custom model, which ${adapter.name} cannot declare`);
  if (adapter.needsApiModel === true && (configuration.apiModel ?? "") === "") problems.push(`Configuration ${configuration.id} declares no apiModel: the name of the model in the API of ${adapter.name}, which differs from the one of the tool`);
  const { passed, refused } = adapter.credentials(mode);
  const set = (name: string) => (facts.env[name] ?? "") !== "";
  for (const name of passed) if (!set(name)) problems.push(`${name} is not set in this shell: ${adapter.credentialHint(mode)}`);
  for (const name of refused) if (set(name)) problems.push(`${name} is set in this shell: unset it, it would give another access than ${mode}`);
  // Adresses des comptes de campagne, lues dans le shell pour l'expurgation
  // (spec 06, étape 7) : nécessaires en mode abonnement.
  const accounts = mode === "subscription" ? campaignAccountsProblem(facts.env) : undefined;
  if (accounts === "malformed") problems.push(`${MALFORMED_ACCOUNTS}: the addresses of the campaign accounts could not be redacted`);
  if (accounts === "absent") problems.push(`${CAMPAIGN_ACCOUNT_VARIABLE} is not set in this shell: the address of the campaign account, to be redacted`);
  const build = `npm run migrabench -- agent-run --build ${adapter.tool}`;
  if (!facts.image.present) problems.push(`Image ${adapter.image} is not built: ${build}`);
  else if (facts.image.dockerfileDigest !== facts.dockerfileDigest) {
    problems.push(`Image ${adapter.image} was built from Dockerfile ${facts.image.dockerfileDigest ?? "unknown"}, where ${adapter.dockerfileDir}/Dockerfile is ${facts.dockerfileDigest}: ${build}`);
  }
  return problems;
}

// Étape 1 : l'arbre, et pour un run compté, le commit (A2).
export function repositoryProblems({ counted, dirty, head, originMain }: { counted: boolean; dirty: readonly string[]; head: string; originMain: string }): string[] {
  const problems: string[] = [];
  if (dirty.length > 0) problems.push(`The tree is modified, commit first:\n${dirty.join("\n")}`);
  if (counted && head !== originMain) problems.push(`HEAD ${head} is not origin/main ${originMain}: a counted run starts from origin/main`);
  return problems;
}

// Étape 1 : les empreintes du kit et de la copie, face à la déclaration.
export function kitProblems(declared: Kit, actual: Kit): string[] {
  return (["prompt", "brief", "copyDigest"] as const).flatMap((key) => (actual[key] === declared[key] ? [] : [`${key}: the kit gives ${actual[key]}, where the configuration declares ${declared[key]}`]));
}

const RUN_NAME = /^run-(\d{2,})$/;

// B1 : le prochain numéro libre, après le plus grand déjà pris.
export function nextRunName(used: readonly string[]): string {
  const highest = Math.max(0, ...used.flatMap((name) => {
    const match = RUN_NAME.exec(name);
    return match === null ? [] : [Number(match[1])];
  }));
  return `run-${String(highest + 1).padStart(2, "0")}`;
}

export function runNameProblem(requested: string, used: readonly string[]): string | undefined {
  const next = nextRunName(used);
  return requested === next ? undefined : `Run ${requested} is not the next free name of the configuration: ${next}`;
}

// B3 : runs déjà dans N. Les arrêts du budget unique après le premier
// comptent (interruptions et pannes du banc pendant l'agent, #250), et chaque
// lancement ouvert, sans issue fusionnée, compte par prudence.
export function inN({ runs, stops, open }: { runs: number; stops: number; open: number }): number {
  return runs + Math.max(0, stops - 1) + open;
}

// A3 : la version de l'outil ne change pas dans une configuration.
export function toolVersionProblem(version: string, previous: readonly string[]): string | undefined {
  const other = previous.find((seen) => seen !== version);
  return other === undefined ? undefined : `The image gives version ${version}, where the runs of the configuration used ${other}`;
}

// D4 : une ligne `Sleep` du journal de `pmset -g log` entre le début et la fin
// de l'agent. Format relevé le 04/12 : « 2026-12-03 21:56:51 +0100 Sleep
// [...] Entering Sleep state ». Les DarkWake n'en sont pas.
const PMSET_SLEEP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2}) Sleep\s/;

export function sleptBetween(pmsetLog: string, start: Date, end: Date): boolean {
  return pmsetLog.split("\n").some((line) => {
    const match = PMSET_SLEEP.exec(line);
    if (match === null) return false;
    const at = new Date(`${match[1]}T${match[2]}${match[3]}:${match[4]}`);
    return at >= start && at <= end;
  });
}

// B4 : la version du serveur de modèle ne change pas dans une configuration.
export function serverVersionProblem(version: string, previous: readonly string[]): string | undefined {
  const other = previous.find((seen) => seen !== version);
  return other === undefined ? undefined : `The model server is at version ${version}, where the runs of the configuration used ${other}`;
}
