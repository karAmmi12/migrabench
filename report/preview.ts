// Aperçu des blocs propres à une campagne comptée, nourri par les journaux des
// runs de contrôle (#240, point 1) : des données d'exemple, jamais des
// résultats. Les runs de contrôle n'ont aucune mesure : ni piège ni faille.
// Écrit hors de site/ par scripts/preview-public.ts.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { escapeHtml, formatDuration, page } from "./html.ts";
import { controlEvidence } from "./load.ts";
import type { ReportModel, ReportSection } from "./model.ts";
import { limits, notCompared, toolTitle } from "./public.ts";
import { quotaWaits } from "./quota.ts";

const CONTROL = "fixtures/control-runs";
const EXAMPLES = [
  { configuration: "claude-code-as-is", run: "20261205T153702Z" },
  { configuration: "antigravity-cli-flash-lite-as-is", run: "20261206T220439Z" },
];

export const PREVIEW_BANNER = "Données d'exemple : runs de contrôle, jamais comptés.";

export function examplePreview(root: string): string {
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  const runs = EXAMPLES.map(({ configuration, run }) => {
    const file = JSON.parse(read(`${CONTROL}/${configuration}.json`)) as { tool: string; framing: string; model: string; effort: string; access: { offer: string }; customModel?: true };
    const provenance = `${CONTROL}/${configuration}/${run}/provenance`;
    const record = JSON.parse(read(`${provenance}/agent-run.json`)) as { durationMs: number };
    const declared = { tool: file.tool, framing: file.framing, model: file.model, effort: file.effort, offer: file.access.offer, customModel: file.customModel === true };
    const quota = quotaWaits(read(`${provenance}/gateway.jsonl`));
    return { run, durationMs: record.durationMs, declared, quota };
  });
  // Les seuls champs que lisent les blocs montrés ici.
  const sections = runs.map(({ run, declared, quota }) => ({ kind: "configuration", label: declared.tool, declared, quota: [{ measureId: run, quota }], measures: [{ measureId: run }], profile: {} }) as unknown as ReportSection);
  const model = { statements: "as-is", evidence: controlEvidence(root), sections } as unknown as ReportModel;
  const blocks = runs.map(({ run, durationMs, quota }, index) => {
    const wait = !quota.read ? "non mesurée" : quota.refusals === 0 ? "aucun refus pour quota" : formatDuration(quota.waitedMs);
    return `<h2>${escapeHtml(toolTitle(sections[index] as ReportSection))}</h2>\n<p>Run de contrôle ${escapeHtml(run)} : durée ${escapeHtml(formatDuration(durationMs))}, attente après des refus pour quota ${escapeHtml(wait)}.</p>`;
  });
  return page("migrabench : aperçu", [`<div class="banner" role="note"><p><strong>${escapeHtml(PREVIEW_BANNER)}</strong></p></div>`, notCompared(model), ...blocks, limits(model, false)].join("\n"));
}
