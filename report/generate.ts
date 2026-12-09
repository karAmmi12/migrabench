// `migrabench report` (spec de l'étape 5, « `migrabench report` », #203) : la
// page technique, la page publique et les pages du guide (docs/guide/, écrit
// au jalon 6 bis), générées depuis les seuls fichiers versionnés. Les pages
// produites sont versionnées sous site/ ; tests/report/report.test.ts les
// régénère et échoue si elles diffèrent. Aucune publication ici : GitHub
// Pages s'active au jalon 6 bis, sur confirmation de Karim.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { guideContext, readGuideParts, renderGuidePages } from "./guide.ts";
import { GUIDE_DIRECTORY, page, PUBLIC_PAGE, TECHNICAL_PAGE } from "./html.ts";
import { loadReportInputs } from "./load.ts";
import { type ReportModel, reportModel } from "./model.ts";
import { renderPublic } from "./public.ts";
import { renderTechnical } from "./technical.ts";

// Dossier des pages produites, depuis la racine du dépôt.
export const SITE = "site";

// Pages produites, par chemin depuis la racine du dépôt.
export function generatePages(root: string): Map<string, string> {
  const model = reportModel(loadReportInputs(root));
  const pages = new Map<string, string>([
    [`${SITE}/${TECHNICAL_PAGE}`, renderTechnical(model)],
    [`${SITE}/${PUBLIC_PAGE}`, renderPublic(model)],
  ]);
  for (const [path, text] of guidePages(root, model)) pages.set(path, text);
  return pages;
}

// Une page par partie de docs/guide/, s'il existe (#241) : un guide qui
// enfreint ses règles fait échouer la génération.
function guidePages(root: string, model: ReportModel): Map<string, string> {
  const parts = readGuideParts(root);
  const pages = new Map<string, string>();
  if (parts === undefined) return pages;
  for (const [file, { title, html }] of renderGuidePages(parts, guideContext(root, model))) pages.set(`${SITE}/${GUIDE_DIRECTORY}/${file.replace(/\.md$/, ".html")}`, page(title, html));
  return pages;
}

// Pages HTML déjà présentes sous site/, par chemin depuis la racine.
export function existingPages(root: string): string[] {
  const walk = (directory: string): string[] =>
    existsSync(join(root, directory))
      ? readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${directory}/${entry.name}`) : entry.name.endsWith(".html") ? [`${directory}/${entry.name}`] : []))
      : [];
  return walk(SITE).toSorted();
}

// Écrit les pages et retire celles qui ne sont plus produites.
export function writePages(root: string): string[] {
  const pages = generatePages(root);
  for (const path of existingPages(root)) if (!pages.has(path)) rmSync(join(root, path));
  for (const [path, text] of pages) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return [...pages.keys()];
}
