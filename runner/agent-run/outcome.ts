// Ce que vaut un lancement d'agent-run, étape 6 de la spec (« Contrôle du
// journal ») ; revue de conception de #234, validée par Karim le 04/12.
//
// Dans l'ordre, la première qui s'applique :
// 1. une panne du banc qu'agent-run a lui-même détectée pendant l'agent
//    (verrou perdu, démon Docker muet, D5) ;
// 2. un signal reçu pendant l'agent, puis une veille de la machine (D1, D4) :
//    interruption, relancée une fois par configuration, puis comptée (le
//    score en décide, D2 de #233) ;
// 3. le journal : session jamais ouverte, accès autre que celui déclaré,
//    limite d'usage avant toute réponse du modèle (C2, C3) : panne du banc ;
// 4. modèle ou effort autres que la déclaration : run substitué (C4) ;
//    ou, pour un lancement cadré, une session d'une autre version de l'outil
//    que les runs sans cadrage (#312, cas 5) ;
// 5. sinon, un run de N, quel que soit son code de sortie (C1), arrêté ou non
//    au plafond, ou par la limite d'usage après la première réponse (C3).
//
// Les causes 1 à 3 ne peuvent pas venir de ce que produit l'agent (règle 7) :
// elles précèdent toute réponse du modèle, ou se lisent dans ce que l'outil
// et le banc écrivent eux-mêmes.
import { type BenchFailureReason, type ConfigurationFile, declaredContext, type StopCause } from "../../score/configuration.ts";
import { jsonLines } from "../../score/cost.ts";
import { ScoreError } from "../../score/input.ts";
import { generates } from "../../score/model-routes.ts";
import { relayStart } from "../../score/gateway-models.ts";
import { relayed, type SessionContext, sessionModels, substitution } from "../../score/session-models.ts";
import type { AgentAdapter } from "../agents/adapter.ts";

export interface LaunchFacts {
  journal: string;
  exitCode: number;
  stoppedAtCeiling: boolean;
  oomKilled?: boolean;
  // Signal reçu pendant que l'agent tournait.
  interruption?: string;
  // Veille de la machine relevée pendant l'agent.
  slept: boolean;
  benchFailure?: { reason: Extract<BenchFailureReason, "bench-lock-lost" | "docker-unresponsive" | "gateway-lost" | "model-server-unavailable" | "model-server-lost">; detail: string };
  // Journal de la passerelle et fichier de session de l'outil (#236).
  gateway?: string;
  rollout?: string;
  // Journal de l'outil, sur sa sortie d'erreur (#235).
  toolLog?: string;
  // Serveur de modèle tombé sans journal à relever : le run compte (C3).
  modelServerStopped?: boolean;
  // Lancement cadré (#312) : version de l'outil que montrent les sessions des
  // runs sans cadrage.
  sessionVersion?: string;
}

export type Outcome =
  | { kind: "run"; stoppedBy?: StopCause }
  | { kind: "substituted"; models: string[]; effort?: string; toolVersion?: string }
  | { kind: "interrupted"; signal: string }
  | { kind: "bench"; reason: BenchFailureReason; detail: string };

// Signal noté pour une veille de la machine.
export const SLEEP_SIGNAL = "sleep";

// Les modèles servis qui ne sont pas ceux demandés, réponses interrompues
// comprises : la règle du score (B3, score/gateway-models.ts), ligne à ligne.
function otherServed({ servedModels = [] }: ConfigurationFile, gateway: string): string[] | undefined {
  const models = gateway
    .split("\n")
    .flatMap((line) => jsonLines(line) ?? [])
    .filter((line) => line["kind"] === "request" && line["allowed"] === true && generates(line["path"]))
    .flatMap((line) => (typeof line["served"] === "string" && line["served"] !== line["model"] && !servedModels.includes(line["served"]) ? [line["served"]] : []));
  return models.length === 0 ? undefined : [...new Set(models)];
}

// Un autre modèle ou une autre version de l'outil pendant un lancement cadré,
// même arrêté avant sa fin (revue de #312) : l'arrêt garde sa cause, et l'écart
// est relevé à côté.
export function framedDeviation(adapter: AgentAdapter, configuration: ConfigurationFile, facts: LaunchFacts): { models?: string[]; toolVersion?: string } | undefined {
  const context: SessionContext = { ...declaredContext(configuration), ...(facts.gateway === undefined ? {} : { gateway: facts.gateway }), ...(facts.toolLog === undefined ? {} : { toolLog: facts.toolLog }) };
  const { toolVersion } = adapter.readSession(facts.journal, facts.toolLog === undefined ? {} : { toolLog: facts.toolLog });
  const otherVersion = facts.sessionVersion !== undefined && toolVersion !== undefined && toolVersion !== facts.sessionVersion;
  let models: string[] | undefined;
  try {
    const found = substitution(configuration, sessionModels(configuration.tool, facts.journal, context));
    if (found.substituted) models = found.models;
  } catch (error) {
    if (!(error instanceof ScoreError)) throw error;
    // Aucune requête n'est allée à son terme, ou le journal est coupé : le
    // modèle servi se lit sur les réponses commencées (relecture de #337).
    models = otherServed(configuration, facts.gateway ?? "");
  }
  return models === undefined && !otherVersion ? undefined : { ...(models === undefined ? {} : { models }), ...(otherVersion ? { toolVersion } : {}) };
}

export function classify(adapter: AgentAdapter, configuration: ConfigurationFile, facts: LaunchFacts): Outcome {
  if (facts.benchFailure !== undefined) return { kind: "bench", ...facts.benchFailure };
  if (facts.interruption !== undefined) return { kind: "interrupted", signal: facts.interruption };
  if (facts.slept) return { kind: "interrupted", signal: SLEEP_SIGNAL };
  const context: SessionContext = { ...declaredContext(configuration), ...(facts.gateway === undefined ? {} : { gateway: facts.gateway }), ...(facts.rollout === undefined ? {} : { rollout: facts.rollout }), ...(facts.toolLog === undefined ? {} : { toolLog: facts.toolLog }) };
  const behind = relayed(configuration.tool, configuration.access.mode);
  // Au relais, un journal de passerelle illisible se juge ci-dessous : il
  // n'est pas donné au lecteur de session, qui lèverait (revue de #256).
  let start;
  if (behind && facts.gateway !== undefined) {
    try {
      start = relayStart(facts.gateway);
    } catch (error) {
      if (!(error instanceof ScoreError)) throw error;
    }
  }
  const { gateway: _, ...withoutGateway } = context;
  const session = adapter.readSession(facts.journal, behind && start === undefined ? withoutGateway : context);
  if (!session.started) return { kind: "bench", reason: "session-not-started", detail: `The journal has no session line of ${adapter.name}` };
  // #256 (A5, B5, B6) : au relais, la passerelle pose le secret de l'accès
  // déclaré, qui est donc conforme par construction ; elle seule dit que le
  // modèle a répondu.
  let answered = session.modelAnswered;
  if (behind) {
    if (start === undefined) return { kind: "bench", reason: "gateway-lost", detail: "The log of the bench gateway cannot be read" };
    if (start.usageLimited) return { kind: "bench", reason: "usage-limit-before-start", detail: "The provider answered 429 before any answer of the model" };
    if (!start.answered) return { kind: "bench", reason: "model-server-unavailable", detail: "The log of the bench gateway shows no request of the model served" };
    answered = true;
  } else {
    if (session.access !== configuration.access.mode) {
      return { kind: "bench", reason: "access-mismatch", detail: `The journal shows access ${session.accessSeen ?? "none written"}, where ${configuration.access.mode} is declared` };
    }
    if (session.usageLimit === true && !session.modelAnswered) return { kind: "bench", reason: "usage-limit-before-start", detail: "The usage limit of the access was reached before any answer of the model" };
    // #236 : en local, la passerelle fait foi ; sans une requête servie, aucun
    // modèle n'a répondu.
    if (configuration.access.mode === "local" && !session.modelAnswered) return { kind: "bench", reason: "model-server-unavailable", detail: "The log of the bench gateway shows no request of the model served" };
  }
  let found;
  try {
    found = substitution(configuration, sessionModels(configuration.tool, facts.journal, context));
  } catch (error) {
    if (!(error instanceof ScoreError)) throw error;
    // Accès distant : le fichier de session est écrit là où l'agent écrit.
    // Après une réponse du modèle, le supprimer ne doit pas valoir une
    // relance : le run compte, et le score le refusera comme non évaluable
    // (relecture de #236).
    if (answered) return { kind: "run" };
    return { kind: "bench", reason: "access-mismatch", detail: error.message };
  }
  if (facts.sessionVersion !== undefined && session.toolVersion !== undefined && session.toolVersion !== facts.sessionVersion) return { kind: "substituted", models: found.models, toolVersion: session.toolVersion };
  if (found.substituted) return { kind: "substituted", models: found.models, ...(found.effort === undefined ? {} : { effort: found.effort }) };
  const stoppedBy: StopCause | undefined = facts.modelServerStopped === true ? "model-server" : session.usageLimit === true ? "usage-limit" : undefined;
  return stoppedBy === undefined ? { kind: "run" } : { kind: "run", stoppedBy };
}

