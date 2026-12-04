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
// 5. sinon, un run de N, quel que soit son code de sortie (C1), arrêté ou non
//    au plafond, ou par la limite d'usage après la première réponse (C3).
//
// Les causes 1 à 3 ne peuvent pas venir de ce que produit l'agent (règle 7) :
// elles précèdent toute réponse du modèle, ou se lisent dans ce que l'outil
// et le banc écrivent eux-mêmes.
import { type BenchFailureReason, type ConfigurationFile, type StopCause } from "../../score/configuration.ts";
import { sessionModels, substitution } from "../../score/session-models.ts";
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
  benchFailure?: { reason: Extract<BenchFailureReason, "bench-lock-lost" | "docker-unresponsive">; detail: string };
}

export type Outcome =
  | { kind: "run"; stoppedBy?: StopCause }
  | { kind: "substituted"; models: string[]; effort?: string }
  | { kind: "interrupted"; signal: string }
  | { kind: "bench"; reason: BenchFailureReason; detail: string };

// Signal noté pour une veille de la machine.
export const SLEEP_SIGNAL = "sleep";

export function classify(adapter: AgentAdapter, configuration: ConfigurationFile, facts: LaunchFacts): Outcome {
  if (facts.benchFailure !== undefined) return { kind: "bench", ...facts.benchFailure };
  if (facts.interruption !== undefined) return { kind: "interrupted", signal: facts.interruption };
  if (facts.slept) return { kind: "interrupted", signal: SLEEP_SIGNAL };
  const session = adapter.readSession(facts.journal);
  if (!session.started) return { kind: "bench", reason: "session-not-started", detail: `The journal has no session line of ${adapter.name}` };
  if (session.access !== configuration.access.mode) {
    return { kind: "bench", reason: "access-mismatch", detail: `The journal shows access ${session.accessSeen ?? "none written"}, where ${configuration.access.mode} is declared` };
  }
  if (session.usageLimit === true && !session.modelAnswered) return { kind: "bench", reason: "usage-limit-before-start", detail: "The usage limit of the access was reached before any answer of the model" };
  const found = substitution(configuration, sessionModels(configuration.tool, facts.journal));
  if (found.substituted) return { kind: "substituted", models: found.models, ...(found.effort === undefined ? {} : { effort: found.effort }) };
  return session.usageLimit === true ? { kind: "run", stoppedBy: "usage-limit" } : { kind: "run" };
}

