// `migrabench report` (spec de l'étape 5, « `migrabench report` », #203) : la
// page technique, la page publique et les pages du guide (docs/guide/, écrit
// au jalon 6 bis), générées depuis les seuls fichiers versionnés. Les pages
// produites sont versionnées sous site/ ; tests/report/generate.test.ts les
// régénère et échoue si elles diffèrent. Aucune publication ici : GitHub
// Pages s'active au jalon 6 bis, sur confirmation de Karim.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GUIDE_DIRECTORY, page, PUBLIC_PAGE, renderGuide, TECHNICAL_PAGE } from "./html.ts";
import { loadReportInputs } from "./load.ts";
import { reportModel } from "./model.ts";
import { renderPublic } from "./public.ts";
import { renderTechnical } from "./technical.ts";

// Dossier des pages produites, depuis la racine du dépôt.
export const SITE = "site";
export const GUIDE_SOURCES = "docs/guide";

// Pages produites, par chemin depuis la racine du dépôt.
export function generatePages(root: string): Map<string, string> {
  const model = reportModel(loadReportInputs(root));
  const pages = new Map<string, string>([
    [`${SITE}/${TECHNICAL_PAGE}`, renderTechnical(model)],
    [`${SITE}/${PUBLIC_PAGE}`, renderPublic(model)],
  ]);
  for (const [path, text] of guidePages(root)) pages.set(path, text);
  return pages;
}

// Une page par fichier Markdown de docs/guide/, s'il existe.
function guidePages(root: string): Map<string, string> {
  const sources = join(root, GUIDE_SOURCES);
  const pages = new Map<string, string>();
  if (!existsSync(sources)) return pages;
  for (const name of readdirSync(sources).filter((file) => file.endsWith(".md")).toSorted()) {
    const { title, html } = renderGuide(readFileSync(join(sources, name), "utf8"), name.replace(/\.md$/, ""));
    pages.set(`${SITE}/${GUIDE_DIRECTORY}/${name.replace(/\.md$/, ".html")}`, page(title, html));
  }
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
