// Les runs d'une section, dans un seul ordre pour la page publique, la page
// technique et le guide (#286) : les runs mesurés dans l'ordre du profil,
// puis les arrêts comptés par heure d'arrêt, dans l'ordre où
// score/configuration.ts les range (relecture de #287, point 4). Un arrêt
// compté n'a rien livré, mais il compte dans N (ADR 0011, D3 de
// score/tool-profile.ts) : un dénominateur sans lui laisserait k dépasser N.
import { runCountOf } from "../score/tool-profile.ts";
import type { ReportSection } from "./model.ts";

export function runOrder(section: ReportSection): string[] {
  return [...section.measures.map(({ measureId }) => measureId), ...countedStops(section).map(({ record }) => record)];
}

// Les arrêts comptés de la section, par heure d'arrêt, avec leur cause :
// l'en-tête du profil les garde dans l'ordre de score/configuration.ts.
export function countedStops(section: ReportSection): { record: string; cause: "interrupted" | "bench-failure" }[] {
  const { notComplete, header } = section.profile;
  const records = header?.relaunch.counted ?? [...notComplete.interrupted, ...notComplete["bench-failure"]];
  return records.map((record) => ({ record, cause: notComplete.interrupted.includes(record) ? ("interrupted" as const) : ("bench-failure" as const) }));
}

// N de la section : `runCountOf`, que l'ordre des runs doit donner aussi.
export function runCount(section: ReportSection): number {
  const n = runCountOf(section.profile);
  const order = runOrder(section).length;
  if (n !== order) throw new Error(`Section ${section.label} counts ${n} runs, where its order lists ${order}`);
  return n;
}

// Numéro d'un run, de 1 à N ; jamais 0 pour un run hors de la section.
export function runNumber(section: ReportSection, id: string): number {
  const index = runOrder(section).indexOf(id);
  if (index === -1) throw new Error(`${id} is not a run of section ${section.label}`);
  return index + 1;
}
