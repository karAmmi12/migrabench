// Page d'accueil du site (#243) : l'adresse nue du site mène aux autres pages
// par des liens, jamais par une redirection. Ni outil nommé, ni chiffre, ni
// résultat : ils se lisent avec leurs limites, sur les pages elles-mêmes.
import { GUIDE_PARTS, guidePage } from "./guide.ts";
import { escapeHtml, link, page, PUBLIC_PAGE, TECHNICAL_PAGE } from "./html.ts";
import { authorship, notReadYet } from "./public.ts";

const HOME_TITLE = "migrabench";
const PRESENTATION = "migrabench est un banc de mesure : il compare une application web ancienne à ses réécritures par des agents d'intelligence artificielle.";

export function renderHome(): string {
  const entries = [
    `${link(PUBLIC_PAGE, "Page publique")} : les résultats et leurs limites, en clair.`,
    `${link(TECHNICAL_PAGE, "Page technique")} : le détail de chaque mesure, pour un lecteur technique.`,
    ...GUIDE_PARTS.map(({ file, title }) => `Guide : ${link(guidePage(file), title)}.`),
  ];
  return page(
    HOME_TITLE,
    [`<h1>${escapeHtml(HOME_TITLE)}</h1>`, notReadYet(), `<p>${escapeHtml(PRESENTATION)}</p>`, `<ul>\n${entries.map((entry) => `<li>${entry}</li>`).join("\n")}\n</ul>`, authorship()].join("\n"),
  );
}
