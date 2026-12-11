// Les défauts introduits d'une section, chacun avec ses runs en deux parts
// (#240, décision de Karim du 11/12) : ceux où le banc a constaté l'échec, et
// ceux où il n'a pas pu aller jusqu'à la vérification. Le profil d'outil
// (score/tool-profile.ts) ne les distingue pas ; l'issue est dans le profil de
// chaque run. Le décompte ne change pas : chaque run d'un défaut est d'un côté,
// et d'un seul.
import type { IntroducedDefect } from "../score/profile.ts";
import type { DefectRef } from "../score/tool-profile.ts";
import type { ReportSection } from "./model.ts";

export interface DefectLine {
  defect: DefectRef;
  failed: string[];
  notChecked: string[];
}

// Issues qui ne constatent rien : scénario non atteint, porte non évaluable ou
// en erreur.
const NOT_CHECKED: readonly string[] = ["unreached", "not-evaluable", "errored"];

export function defectsByOutcome(section: ReportSection): DefectLine[] {
  const profiles = new Map(section.profile.profiles.map((profile) => [profile.run.measureId, profile]));
  return section.profile.introducedDefects.map(({ defect, runs }) => {
    const line: DefectLine = { defect, failed: [], notChecked: [] };
    for (const id of runs) {
      const found = profiles.get(id)?.introducedDefects?.find((candidate) => same(defect, candidate));
      if (found === undefined) throw new Error(`Run ${id} of section ${section.label} has no introduced defect ${JSON.stringify(defect)}`);
      line[NOT_CHECKED.includes(found.outcome) ? "notChecked" : "failed"].push(id);
    }
    return line;
  });
}

function same(ref: DefectRef, defect: IntroducedDefect): boolean {
  if ("scenario" in ref || "scenario" in defect) return "scenario" in ref && "scenario" in defect && ref.scenario === defect.scenario;
  const part = (entry: DefectRef | IntroducedDefect) => ("counter" in entry ? entry.counter : "couple" in entry ? [entry.couple.rule, entry.couple.screen] : undefined);
  return ref.gate === defect.gate && ref.name === defect.name && JSON.stringify(part(ref)) === JSON.stringify(part(defect));
}
