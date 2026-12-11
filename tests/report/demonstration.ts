// Le rapport de démonstration du candidat d'essai, tel que report/report.json
// le décrivait jusqu'à #239 (copie de ce fichier à 97f935f). Depuis, le
// rapport versionné est celui de la campagne AS-IS : les tests qui partent de
// la démonstration la chargent ici, depuis les mêmes fichiers versionnés.
import { ROOT } from "../../shared/root.ts";
import { loadReportInputs, type ReportFile } from "../../report/load.ts";
import type { ReportInputs } from "../../report/model.ts";

export const DEMONSTRATION_REPORT: ReportFile = {
  format: "report/1",
  campaign: "results/campaigns/20261203-25755f0-reference.json",
  demonstrations: ["results/demonstrations/20261203-25755f0-trial-claude-code-20261126.json"],
  configurations: [],
};

export const demonstrationInputs = (): ReportInputs => loadReportInputs(ROOT, DEMONSTRATION_REPORT);
