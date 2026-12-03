// Phases d'une mesure en cours (runner/measure.ts) : ouverture, fermeture avec
// leur issue, et arrêt de la mesure.
import type { PhaseName, PhaseOutcome, PhaseRecord } from "./verdict.ts";

// Chaque appel ouvre une phase et rend la fonction qui la ferme, avec son
// issue (`ok` par défaut), les empreintes de ses bruts et son détail (pour une
// issue qui rend la mesure invalide, sa preuve).
export type ClosePhase<N extends PhaseName> = (outcome?: PhaseOutcome<N>, raw?: Record<string, string>, detail?: string) => void;

// Phases ouvertes par `open` ; `current` rend la phase ouverte et pas encore
// fermée, pour y ranger une erreur imprévue (#68). `stop` ferme la phase en
// cours avec la cause qui arrête la mesure, `interrupted` (#71) ou
// `docker-unresponsive` (#118), et rend vrai s'il y en avait une : ensuite,
// les phases arrêtées ne peuvent plus ni se fermer ni en ouvrir une autre.
// Seule la clôture s'ouvre encore.
//
// `establish` : l'issue de la phase en cours est établie, il ne lui reste qu'à
// relever ses bruts. Un démon muet pendant ce relevé ne l'efface pas (spec de
// l'étape 3, « Classement ») : la phase se ferme avec elle, et `stop` rend faux,
// la cause restant à ranger. Une interruption passe devant.
export function startPhases(phases: PhaseRecord[]) {
  let current: { name: PhaseName; close: ClosePhase<PhaseName>; established?: { outcome: PhaseOutcome; detail: string } } | undefined;
  let stopped = false;
  const open = <N extends PhaseName>(name: N): ClosePhase<N> => {
    if (stopped && name !== "closing") throw new Error(`Phase ${name} not opened: the measure is stopped`);
    const startedAt = new Date();
    const entry: NonNullable<typeof current> = { name, close: undefined as unknown as ClosePhase<PhaseName> };
    const closing = stopped;
    const close: ClosePhase<N> = (outcome = "ok", raw = {}, detail) => {
      if (stopped && !closing) return;
      phases.push({
        name,
        outcome,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        raw,
        ...(detail === undefined ? {} : { detail }),
      } as PhaseRecord);
      if (current === entry) current = undefined;
    };
    entry.close = close as ClosePhase<PhaseName>;
    current = entry;
    return close;
  };
  const stop = (cause: "interrupted" | "docker-unresponsive", detail: string): boolean => {
    const entry = current;
    const kept = cause === "docker-unresponsive" ? entry?.established : undefined;
    if (kept !== undefined) entry?.close(kept.outcome, {}, kept.detail);
    else entry?.close(cause, {}, detail);
    stopped = true;
    return entry !== undefined && kept === undefined;
  };
  const establish = (outcome: PhaseOutcome, detail: string) => {
    if (current !== undefined) current.established = { outcome, detail };
  };
  return { open, current: () => current, stop, establish };
}
