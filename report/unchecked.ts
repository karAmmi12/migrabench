// Ce que le banc n'a pas pu vérifier (#240, décision de Karim du 11/12 et
// revues de la PR) : le score le compte contre le candidat, jamais comme une
// réussite ; les pages le disent à part d'un échec constaté. Rien ici ne change
// un état ni un décompte du score.
import type { GateResult } from "../gates/result.ts";
import type { ScenarioStatus } from "../score/input.ts";
import type { ToolTrapLine } from "../score/tool-profile.ts";
import type { TrapLine } from "../score/traps.ts";
import type { ReportSection } from "./model.ts";

// Table complète : une issue nouvelle ne compile pas sans être rangée.
const UNCHECKED: Record<GateResult["outcome"] | ScenarioStatus, boolean> = {
  passed: false,
  failed: false,
  measured: false,
  unreached: true,
  "not-evaluable": true,
  errored: true,
};

export function isUnchecked(outcome: keyof typeof UNCHECKED): boolean {
  return UNCHECKED[outcome];
}

// Piège à corriger : la marque du score (`notEvaluable`), seule source des
// critères, des failles et des pièges. Elle couvre l'accusé de remise non
// servi, qu'il n'ait pas été atteint ou qu'il ait échoué : la porte du secret
// n'a alors rien vu (relecture de #301). Le score ne marque pas un piège à
// préserver : non vérifié quand aucun de ses scénarios n'a échoué pour de bon.
export function trapUnchecked({ family, notEvaluable, causes }: TrapLine): boolean {
  if (family === "to-fix") return notEvaluable === true;
  return causes.length > 0 && causes.every(({ outcome }) => isUnchecked(outcome));
}

// Les runs complets où un piège n'a pas pu être vérifié.
export function uncheckedTrapRuns(section: ReportSection, trap: string): string[] {
  return section.profile.profiles.filter((run) => (run.traps ?? []).some((line) => line.trap === trap && (line.state === "not-fixed" || line.state === "lost") && trapUnchecked(line))).map(({ run }) => run.measureId);
}

// Les runs « que le banc n'a pas pu vérifier » d'une ligne de piège : ceux du
// score, et ceux d'un piège à préserver dont aucun scénario n'a été atteint.
export function notEvaluableRuns(section: ReportSection, line: ToolTrapLine): string[] {
  const unchecked = uncheckedTrapRuns(section, line.trap);
  return [...line.notEvaluable, ...unchecked.filter((id) => !line.notEvaluable.includes(id))];
}
