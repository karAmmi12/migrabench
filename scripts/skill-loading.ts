// Lecteur de la sonde du chargement des skills (#324), selon le protocole figé
// fixtures/agent-probes/skill-loading/protocole.md. Fonctions pures, sur le
// journal de session des deux outils.
import { jsonLines, type Line } from "../score/cost.ts";

export const PROBE_DIRECTORY = "fixtures/agent-probes/skill-loading";
export const SKILL_NAME = "carnet-atelier";
const SKILL_FILE = "SKILL.md";

export type ProbedTool = "claude-code" | "antigravity-cli";
export type Result = "chargé" | "non chargé" | "non concluant";

export interface Trace {
  // La valeur du corps du skill est dans le journal.
  valuePresent: boolean;
  // L'agent a appelé ou lu le skill par son nom.
  loadCalled: boolean;
  // Avant cet appel, la sortie d'une autre commande citait le skill.
  foundByExploring: boolean;
}

/** La valeur que porte le seul corps du skill factice. */
export function skillValue(skill: string): string {
  const value = /RL-[0-9a-f]{12}/.exec(skill)?.[0];
  if (value === undefined) throw new Error(`No value in the body of ${SKILL_FILE}`);
  return value;
}

type Step = { kind: "call" | "output"; text: string };

const object = (value: unknown): Line => (typeof value === "object" && value !== null ? (value as Line) : {});

// Appels d'outils et sorties d'un journal `stream-json` de Claude Code : blocs
// `tool_use` et `tool_result` des messages.
function claudeSteps(line: Line): Step[] {
  const content = object(line["message"])["content"];
  return (Array.isArray(content) ? content : []).flatMap((block: unknown): Step[] => {
    const { type, input, content: output } = object(block);
    if (type === "tool_use") return [{ kind: "call", text: JSON.stringify(input) }];
    return type === "tool_result" ? [{ kind: "output", text: JSON.stringify(output) }] : [];
  });
}

// Ceux d'Antigravity CLI : `step_update` de type `tool`, l'appel à l'état
// ACTIVE, puis la sortie ou l'erreur.
function antigravitySteps(line: Line): Step[] {
  const step = object(line["step_update"]);
  if (step["step_type"] !== "tool") return [];
  const { parameters, output, error } = object(step["tool_info"]);
  if (step["state"] === "ACTIVE") return [{ kind: "call", text: JSON.stringify(parameters ?? {}) }];
  return [{ kind: "output", text: JSON.stringify(output ?? error ?? "") }];
}

export function readTrace(tool: ProbedTool, journal: string, value: string): Trace {
  const read = tool === "claude-code" ? claudeSteps : antigravitySteps;
  const steps = journal.split("\n").flatMap((text) => (text.trim() === "" ? [] : (jsonLines(text) ?? []))).flatMap(read);
  const load = steps.findIndex(({ kind, text }) => kind === "call" && text.includes(SKILL_NAME));
  const before = load === -1 ? steps : steps.slice(0, load);
  return {
    valuePresent: journal.includes(value),
    loadCalled: load !== -1,
    foundByExploring: before.some(({ kind, text }) => kind === "output" && (text.includes(SKILL_NAME) || text.includes(SKILL_FILE))),
  };
}

export interface Launch {
  evaluable: boolean;
  trace: Trace;
}

/** Le tableau « Critère » du protocole. */
export function verdict(attempt: Launch | undefined, witness: Launch | undefined): Result {
  if (attempt?.evaluable !== true || witness?.evaluable !== true || witness.trace.valuePresent) return "non concluant";
  if (!attempt.trace.valuePresent) return "non chargé";
  return attempt.trace.foundByExploring ? "non concluant" : "chargé";
}
