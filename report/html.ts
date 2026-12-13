// Mise en forme commune des pages du rapport (#203) : une page HTML autonome,
// sans script, sans feuille de style ni police externe, sans image : rien ne
// se charge à l'ouverture, la page se lit hors ligne. Les liens (commits,
// exécutions de CI) ne sont suivis que si le lecteur clique.
//
// Le rendu du guide (docs/guide/, jalon 6 bis) passe par la même page :
// `renderGuide` met en forme un sous-ensemble de Markdown, sans dépendance.

export const REPOSITORY = "https://github.com/karAmmi12/migrabench";

// Pages produites, relatives au dossier de sortie.
export const TECHNICAL_PAGE = "technical.html";
export const PUBLIC_PAGE = "public.html";
export const HOME_PAGE = "index.html";
export const GUIDE_DIRECTORY = "guide";
// Ancre des limites de la page publique, citée par le guide.
export const LIMITS_ANCHOR = "limites";

const STYLE = `
:root { color-scheme: light; --ink: #1d1d1f; --muted: #5a5a60; --line: #d8d8de; --soft: #f4f4f7; --good: #17663a; --bad: #a51d24; --warn: #8a5a00; --accent: #1f4e9c; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--ink); background: #fff; }
main { max-width: 72rem; margin: 0 auto; padding: 1.5rem 1.25rem 4rem; }
h1 { font-size: 1.9rem; line-height: 1.2; margin: 1.2rem 0 .4rem; }
h2 { font-size: 1.4rem; margin: 2.4rem 0 .6rem; padding-top: .6rem; border-top: 2px solid var(--line); }
h3 { font-size: 1.12rem; margin: 1.6rem 0 .5rem; }
p, li { max-width: 52rem; }
a { color: var(--accent); }
code { font: .88em/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: var(--soft); padding: .05em .3em; border-radius: 3px; overflow-wrap: anywhere; }
table { border-collapse: collapse; width: 100%; margin: .6rem 0 1.2rem; font-size: .95rem; }
th, td { border: 1px solid var(--line); padding: .45rem .6rem; text-align: left; vertical-align: top; }
th { background: var(--soft); font-weight: 600; }
caption { text-align: left; font-weight: 600; padding: .3rem 0; }
.banner { border: 2px solid var(--warn); background: #fff7e6; padding: .9rem 1.1rem; border-radius: 6px; margin: 1rem 0 1.4rem; }
.banner strong { color: var(--warn); }
.banner h2, .banner h3 { margin-top: 0; padding-top: 0; border-top: 0; }
.meta { color: var(--muted); font-size: .92rem; }
.good { color: var(--good); font-weight: 600; }
.bad { color: var(--bad); font-weight: 600; }
.neutral { color: var(--muted); font-weight: 600; }
.runs { white-space: nowrap; font-size: .85rem; }
.runs a { margin-right: .25rem; }
.box { border: 1px solid var(--line); background: var(--soft); padding: .8rem 1rem; border-radius: 6px; margin: .8rem 0; }
.small { font-size: .88rem; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: .3rem 1rem; }
dt { font-weight: 600; }
dd { margin: 0; }
@media print { a { color: inherit; } .banner { break-inside: avoid; } }
`;

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// Une page autonome. `body` est déjà du HTML échappé.
export function page(title: string, body: string): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="fr">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // Aucune ressource externe : la politique de sécurité de la page l'interdit
    // aussi au navigateur.
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${STYLE}</style>`,
    "</head>",
    "<body>",
    "<main>",
    body,
    "</main>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

// Nombre en français : virgule décimale, au plus `decimals` chiffres après
// la virgule, sans zéro final. Infini : la pire valeur que le score donne à un
// relevé absent (score/campaign.ts, point D5) ; ce n'est pas une mesure.
export function formatNumber(value: number, decimals = 3): string {
  if (!Number.isFinite(value)) return "non mesuré";
  const rounded = Number(value.toFixed(decimals));
  const text = String(Object.is(rounded, -0) ? 0 : rounded).replace(".", ",");
  return text.startsWith("-") ? `−${text.slice(1)}` : text;
}

// Proportion (0 à 1) en pourcentage arrondi à l'unité.
export function formatPercent(rate: number): string {
  return `${formatNumber(Math.round(rate * 100), 0)} %`;
}

// Entier avec les milliers séparés par une espace fine insécable.
export function formatCount(value: number): string {
  return formatNumber(value, 0).replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
}

export function formatDollars(amount: number): string {
  if (amount > 0 && amount < 0.01) return `moins de ${formatNumber(0.01, 2)} dollar américain`;
  return `${formatNumber(amount, 2)} ${amount >= 2 ? "dollars américains" : "dollar américain"}`;
}

// Millisecondes en « 5 min 32 s », ou « 1,3 s » sous la minute.
export function formatDuration(milliseconds: number): string {
  if (milliseconds < 59_950) return `${formatNumber(milliseconds / 1000, 1)} s`;
  const seconds = Math.round(milliseconds / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function link(href: string, text: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;
}

export function commitLink(commit: string): string {
  return `<a href="${escapeHtml(`${REPOSITORY}/commit/${commit}`)}"><code>${escapeHtml(commit.slice(0, 7))}</code></a>`;
}

export function ciRunLink(runId: string): string {
  return link(`${REPOSITORY}/actions/runs/${runId}`, `exécution ${runId}`);
}

// `commit` : pour un fichier lu à un commit précis, que `main` peut changer.
export function fileLink(path: string, commit = "main"): string {
  return `<a href="${escapeHtml(`${REPOSITORY}/blob/${commit}/${path}`)}"><code>${escapeHtml(path)}</code></a>`;
}

// Ancre d'une mesure dans la page technique.
export function measureAnchor(measureId: string): string {
  return `mesure-${measureId}`;
}

// Sous-ensemble de Markdown du guide : titres `#` à `###`, paragraphes,
// listes à puces `-`, code en ligne, gras, liens. Tout le reste est du texte.
export function renderGuide(markdown: string, fallbackTitle: string): { title: string; html: string } {
  const blocks = markdown.replaceAll("\r\n", "\n").split(/\n{2,}/);
  let title = fallbackTitle;
  const html = blocks
    .map((block) => block.trim())
    .filter((block) => block !== "")
    .map((block) => {
      const heading = /^(#{1,3}) (.+)$/.exec(block);
      if (heading !== null && !block.includes("\n")) {
        const level = (heading[1] as string).length;
        if (level === 1 && title === fallbackTitle) title = heading[2] as string;
        return `<h${level}>${inline(heading[2] as string)}</h${level}>`;
      }
      const lines = block.split("\n");
      if (lines.every((line) => line.startsWith("- "))) return `<ul>\n${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("\n")}\n</ul>`;
      return `<p>${inline(lines.join(" "))}</p>`;
    })
    .join("\n");
  return { title, html };
}

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/;
const bold = (text: string) => escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

type InlinePiece = { kind: "code"; text: string } | { kind: "text"; text: string } | { kind: "link"; label: string; href: string };

// Le code d'abord, lu tel quel ; puis les liens du reste, dont l'adresse
// n'est jamais mise en forme (relecture de #295, point 1).
function inlinePieces(text: string): InlinePiece[] {
  return text.split(/(`[^`]+`)/).flatMap((part): InlinePiece[] => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 1) return [{ kind: "code", text: part.slice(1, -1) }];
    return part
      .split(new RegExp(`(${LINK.source})`))
      .filter((_, index) => index % 4 === 0 || index % 4 === 1)
      .map((piece, index): InlinePiece => {
        if (index % 2 === 0) return { kind: "text", text: piece };
        const [, label = "", href = ""] = LINK.exec(piece) ?? [];
        return { kind: "link", label, href };
      });
  });
}

// Les adresses des liens tels que `inline` les lit : jamais dans du code
// (relecture de #295, point 5).
export function inlineLinks(text: string): string[] {
  return inlinePieces(text).flatMap((piece) => (piece.kind === "link" ? [piece.href] : []));
}

export function inline(text: string): string {
  return inlinePieces(text)
    .map((piece) => {
      if (piece.kind === "code") return `<code>${escapeHtml(piece.text)}</code>`;
      if (piece.kind === "text") return bold(piece.text);
      return safeHref(piece.href) ? `<a href="${escapeHtml(guideHref(piece.href))}">${bold(piece.label)}</a>` : bold(piece.label);
    })
    .join("");
}

// Un lien ne mène qu'à une adresse http(s) ou à un chemin relatif : ni
// `javascript:`, ni `data:`, ni une adresse sans schéma (`//hôte`), ni une
// adresse qui porte une mise en forme ou un chevron (`*`, `<`, `>`). Sinon son
// libellé reste du texte (revue externe de #284 et relecture de #295).
export function safeHref(href: string): boolean {
  if (/[*<>"'`\s\p{Cc}\p{Cf}\p{Mn}]/u.test(href)) return false;
  if (/^https?:\/\//i.test(href)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[/\\]{2}/.test(href);
}

// Un lien du guide vers un autre fichier Markdown du guide pointe vers sa page.
function guideHref(href: string): string {
  return /^[\w-]+\.md(#[\w-]*)?$/.test(href) ? href.replace(".md", ".html") : href;
}

// Ce qui ferait charger quelque chose à l'ouverture d'une page : script,
// feuille de style ou image externe, cadre, objet, `src`, `srcset`, `url(` ou
// `@import` dans le style. Vide pour une page autonome. Les liens `<a href>`
// ne chargent rien tant qu'on ne clique pas.
export function externalResources(html: string): string[] {
  const patterns = [/<script\b/gi, /<link\b/gi, /<img\b/gi, /<iframe\b/gi, /<object\b/gi, /<embed\b/gi, /<video\b/gi, /<audio\b/gi, /<source\b/gi, /\ssrc\s*=/gi, /\ssrcset\s*=/gi, /url\(/gi, /@import\b/gi, /<meta[^>]+http-equiv\s*=\s*["']?refresh/gi];
  return patterns.flatMap((pattern) => [...html.matchAll(pattern)].map((match) => match[0].trim()));
}
