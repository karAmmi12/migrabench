// Guide v1 (spec de l'étape 6, « Guide v1 » ; #241, revue de conception
// validée par Karim le 09/12). docs/guide/ a deux parties, « Migrer avec un
// agent » et « Vérifier une migration faite par un agent ». Chaque
// recommandation commence par une ligne de déclaration :
//
//   {#identifiant · niveau · catégorie · source ; source}
//
// suivie de sa phrase, dans le même paragraphe. Le générateur affiche le
// niveau et la source, et pour un « mesuré » il lit lui-même k sur N et le
// périmètre dans le modèle du rapport : aucun nombre n'est écrit à la main.
//
// Le texte écrit par l'auteur (titres, introductions, phrases) est contrôlé
// mécaniquement, quelle que soit la catégorie déclarée : aucun nombre (en
// chiffres, en lettres ou dans du code), aucun nom d'outil, de modèle ou de
// configuration, aucun verbe de préférence, aucun mot de cadrage hors d'une
// piste de cadrage. Le contrôle lit le texte tel que la page l'affiche
// (Markdown rendu, balises retirées, normalisé NFC) et refuse les caractères
// invisibles (revue externe de #284, #294). C'est un garde-fou lexical : la
// relecture reste la dernière barrière.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { commitLink, escapeHtml, fileLink, GUIDE_DIRECTORY, inline, inlineLinks, link, renderGuide, REPOSITORY, safeHref } from "./html.ts";
import type { ReportModel, ReportSection } from "./model.ts";
import { authorship, measuredWarning, notReadYet, priceRange, toolTitle, warningReminder } from "./public.ts";
import { runCount } from "./runs.ts";
import { notEvaluableRuns } from "./unchecked.ts";
import { ACCESS_WORDING, FIDELITY_LOSS_WORDING, NOT_COMPLETE_WORDING, NOT_EVALUABLE_WORDING, PRICE_BASIS, PRICE_UNIT, TOOL_WORDING, TRAP_STATE_WORDING, TRAP_WORDING } from "./wording.ts";

export const GUIDE_SOURCES = "docs/guide";
export const RETIRED_IDS = `${GUIDE_SOURCES}/retired-ids.json`;

export const GUIDE_PARTS = [
  { file: "migrer.md", title: "Migrer avec un agent" },
  { file: "verifier.md", title: "Vérifier une migration faite par un agent" },
] as const;

// Page produite pour un fichier du guide, relative au dossier de sortie.
export const guidePage = (file: string) => `${GUIDE_DIRECTORY}/${file.replace(/\.md$/, ".html")}`;

export type Level = "mesuré" | "observé" | "piste";
const LEVEL_WORDING: Record<Level, string> = { mesuré: "Mesuré", observé: "Observé", piste: "Piste" };
const CATEGORIES = ["vérification", "migration", "environnement", "cadrage", "choix d'outil"] as const;
type Category = (typeof CATEGORIES)[number];

export interface GuidePart {
  file: string;
  markdown: string;
}

export interface GuideContext {
  model: ReportModel;
  // Fichiers suivis par Git dans le dépôt.
  versioned: ReadonlySet<string>;
  read: (path: string) => string;
  // Noms d'outils, de fournisseurs, de modèles et de configurations.
  names: readonly string[];
  // Dossiers des runs que listent les configurations versionnées
  // (candidates/<configuration>/<run>).
  runs: ReadonlySet<string>;
  retired: readonly string[];
}

export class GuideError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(`The guide is refused:\n${problems.join("\n")}`);
    this.problems = problems;
  }
}

// Outils, fournisseurs et modèles que le texte de l'auteur ne nomme jamais, en
// plus de ceux que lisent les configurations : un choix d'outil se ferait par
// eux. La liste n'est pas exhaustive : la relecture reste la dernière barrière.
const VENDOR_NAMES = ["claude", "anthropic", "sonnet", "opus", "haiku", "fable", "gemini", "google", "antigravity", "codex", "openai", "chatgpt", "gpt", "gpt-oss", "ollama", "opencode", "aider", "cursor", "copilot", "mistral", "llama", "qwen", "deepseek", "hydrogen", "flash lite", "ai studio"];

// Nombres en lettres, français et anglais (lecture la plus stricte, point C1).
// « un » et « une » restent permis : ce sont aussi des articles.
const NUMBER_WORDS = [
  "zéro", "zero", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "vingt", "vingts",
  "trente", "quarante", "cinquante", "soixante", "septante", "huitante", "octante", "nonante", "cent", "cents", "mille", "million", "millions", "milliard", "milliards",
  "dizaine", "dizaines", "douzaine", "douzaines", "quinzaine", "quinzaines", "vingtaine", "vingtaines", "centaine", "centaines", "millier", "milliers",
  "moitié", "moitiés", "tiers", "quart", "quarts", "demi", "demie", "demis", "demies", "double", "doubles", "triple", "triples", "quadruple", "quadruples",
  "zéros", "premièrement", "premier", "premiers", "première", "premières", "second", "seconds", "seconde", "secondes", "pourcent", "pourcentage", "pourcentages",
  "one", "two", "three", "four", "five", "seven", "eight", "nine", "ten", "eleven", "twelve", "twenty", "hundred", "thousand", "million", "first", "third", "half", "once", "twice", "percent",
];
// Verbes de préférence et mots du cadrage, par radicaux. Les verbes se lisent
// sur le texte sans accents : « préfère » et « préférez » s'y écrivent
// « prefer- ».
// « recommandation » et « option » restent permis.
const PREFERENCE_VERBS = /(?<!\p{L})(?:prefer\p{L}*|privilegi\p{L}*|choisi\p{L}*|recommand(?!ation)\p{L}*|conseill\p{L}*|opt(?:e|es|ent|ez|ons|er|ee|ees|ant)|adopt\p{L}*|favoris\p{L}*|retenez|selectionnez|mieux\s+vau\p{L}*|vau\p{L}*\s+mieux)(?!\p{L})/giu;
// Le cadrage se lit sur le texte accentué : « cadré » est le verbe, « cadre »
// le nom, permis (« dans le cadre de » ; relecture de #295, point 8).
const FRAMING_WORDS = /(?<!\p{L})(?:cadrag\p{L}*|cadr(?:er|ez|ent|ons|ant|ai|ais|ait|aient|é|ée|és|ées)|encadr\p{L}*|harnais|harness\p{L}*|framing\p{L}*|skills?)(?!\p{L})|\p{L}*prompt\p{L}*/giu;
// Un « mesuré » ne dit que le fait lu : ni comparaison (point D3), ni
// quantité écrite à la main.
const MEASURED_WORDS = [
  "mieux", "meilleur", "meilleure", "meilleurs", "meilleures", "pire", "pires", "moins", "plus", "davantage", "supérieur", "supérieure", "supérieurs", "supérieures", "inférieur", "inférieure", "inférieurs", "inférieures",
  "aucun", "aucune", "aucuns", "aucunes", "tous", "toutes", "chaque", "jamais", "toujours", "plupart", "majorité", "minorité", "plusieurs", "nombreux", "nombreuses", "quelques", "rarement", "souvent", "systématiquement", "partout",
];
const ROMAN = /^M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
// Sigles qui s'écrivent aussi en chiffres romains.
const NOT_ROMAN = ["CLI", "CI", "CD", "MD"];
// Caractères invisibles ou de contrôle, lus après la normalisation NFC : format
// (\p{Cf}), contrôle (\p{Cc}) hors fin de ligne et tabulation, et marques
// sans chasse (\p{Mn}) qui restent après NFC, comme U+034F ou les sélecteurs
// de variante (relecture de #295, point 2), et tout point de code ignorable
// par défaut (\p{Default_Ignorable_Code_Point}), comme U+3164, qui est une
// lettre (dernière relecture de #295). Un accent du français, composé par
// NFC, n'en est pas un.
const INVISIBLE = /(?![\n\t\r])[\p{Cc}\p{Cf}\p{Mn}\p{Default_Ignorable_Code_Point}]/gu;
const IDENTIFIER = /^[a-z][a-z0-9-]*$/;
const PULL_OR_ISSUE = new RegExp(`^${REPOSITORY.replaceAll(".", "\\.")}/(pull|issues)/[1-9][0-9]*$`);
const RUN = /^(candidates\/[^/]+\/[^/]+)(?:\/.*)?$/;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (text: string, words: readonly string[]) => words.filter((candidate) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(candidate)}(?![\\p{L}\\p{N}])`, "iu").test(text));

// Le texte sans accents.
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");

// Nombres écrits par l'auteur : chiffres de toute écriture, pourcentages,
// nombres en lettres, ordinaux en « -ième », chiffres romains. Les mots se
// lisent sans accents : « troisieme » est « troisième » (relecture de #295,
// point 7).
function numbersIn(text: string): string[] {
  const folded = fold(text);
  const found = [...(text.match(/\p{N}+/gu) ?? []), ...(text.match(/[%‰％]/g) ?? []), ...word(folded, NUMBER_WORDS.map(fold))];
  found.push(...(folded.match(/(?<!\p{L})\p{L}+ieme(?:s|ment)?(?!\p{L})/giu) ?? []));
  found.push(...(text.match(/(?<![\p{L}\p{N}])[IVXLCDM]{2,}(?![\p{L}\p{N}])/gu) ?? []).filter((token) => ROMAN.test(token) && !NOT_ROMAN.includes(token)));
  return found;
}

// Les mots d'un nom ou d'un texte, pour les comparer : accents retirés,
// camelCase et séparateurs (espaces, tirets, soulignés) coupés, chiffres
// laissés de côté.
function nameWords(text: string): string[] {
  const split = fold(text)
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");
  return (split.match(/\p{L}+/gu) ?? []).map((part) => part.toLowerCase());
}

// Les noms que le texte écrit : un nom est trouvé si une suite de mots du
// texte, collés, l'écrit en entier (« Claude Code », « claude_code »,
// « ClaudeCode » et « claudecode » écrivent tous « claudecode »).
function namesIn(text: string, names: readonly string[]): string[] {
  const words = nameWords(text);
  return names.filter((name) => {
    const glued = nameWords(name).join("");
    if (glued === "") return false;
    for (let start = 0; start < words.length; start += 1) {
      let joined = "";
      for (let end = start; end < words.length && joined.length < glued.length; end += 1) joined += words[end];
      if (joined === glued) return true;
    }
    return false;
  });
}

// Le texte tel que la page l'affiche : Markdown rendu, balises retirées,
// entités décodées, normalisé NFC, caractères invisibles retirés.
function renderedText(markdown: string): string {
  return renderGuide(markdown, "")
    .html.replace(/<[^>]*>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .normalize("NFC")
    .replace(INVISIBLE, "");
}

interface Recommendation {
  part: string;
  id: string;
  level: string;
  category: string;
  sources: string[];
  text: string;
}

type Block = { kind: "text"; markdown: string } | { kind: "recommendation"; recommendation: Recommendation };

function parse(part: GuidePart, problems: string[]): Block[] {
  const blocks = part.markdown
    .replaceAll("\r\n", "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block !== "");
  return blocks.map((block): Block => {
    const [first = "", ...rest] = block.split("\n");
    if (!first.startsWith("{#")) {
      if (block.includes("{#")) problems.push(`${part.file}: a declaration must open its paragraph: ${block}`);
      return { kind: "text", markdown: block };
    }
    if (rest.some((line) => line.includes("{#"))) problems.push(`${part.file}: a declaration must open its paragraph: ${block}`);
    const declaration = /^\{#(.*)\}$/.exec(first);
    const fields = declaration === null ? [] : (declaration[1] as string).split(" · ").map((field) => field.trim());
    const [id = "", level = "", category = "", sources = ""] = fields;
    const recommendation = { part: part.file, id, level, category, sources: sources.split(" ; ").map((source) => source.trim()).filter((source) => source !== ""), text: rest.join(" ").trim() };
    if (fields.length !== 4 || recommendation.sources.length === 0) problems.push(`${part.file}: the declaration ${first} needs an identifier, a level, a category and a source`);
    return { kind: "recommendation", recommendation };
  });
}

// Ancre d'un titre Markdown, comme GitHub : minuscules, ponctuation retirée,
// espaces en tirets.
// Un « # » dans un bloc de code clôturé n'est pas un titre. Les clôtures se
// lisent comme CommonMark : une ouverture est au moins trois « ` » ou « ~ »
// (une ouverture en « ` » n'a pas d'autre « ` » sur sa ligne, sinon c'est du
// code en ligne) ; la fermeture est du même caractère, au moins aussi
// longue, sans rien après (relecture de #295, point 4).
function headingAnchors(markdown: string): string[] {
  let fence: string | undefined;
  const headings: string[] = [];
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    if (fence !== undefined) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (closing !== undefined && closing[0] === fence[0] && closing.length >= fence.length) fence = undefined;
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (opening !== null && !((opening[1] as string)[0] === "`" && (opening[2] as string).includes("`"))) fence = opening[1] as string;
    else {
      const heading = /^#{1,6}\s+(.+)$/.exec(line);
      if (heading !== null) headings.push(heading[1] as string);
    }
  }
  return headings.map((heading) =>
    heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s/g, "-"),
  );
}

const split = (source: string) => {
  const hash = source.indexOf("#");
  return hash === -1 ? { path: source, anchor: undefined } : { path: source.slice(0, hash), anchor: source.slice(hash + 1) };
};

type SourceKind = "journal" | "retro" | "pull" | "issue" | "candidate" | "campaign" | "adr" | "spec" | "other";
const ALLOWED: Record<Exclude<Level, "mesuré">, readonly SourceKind[]> = {
  observé: ["journal", "retro", "pull", "candidate"],
  piste: ["journal", "retro", "pull", "issue", "candidate", "adr", "spec"],
};

function sourceKind(source: string): SourceKind {
  const { path } = split(source);
  const url = PULL_OR_ISSUE.exec(path);
  if (url !== null) return url[1] === "pull" ? "pull" : "issue";
  if (/^docs\/formation\/journal\/[^/]+\.md$/.test(path)) return "journal";
  if (/^docs\/formation\/retros\/[^/]+\.md$/.test(path)) return "retro";
  if (/^docs\/adr\/[^/]+\.md$/.test(path)) return "adr";
  if (/^docs\/specs\/[^/]+\.md$/.test(path)) return "spec";
  if (path.startsWith("candidates/")) return "candidate";
  if (/^results\/campaigns\/[^/]+\.json$/.test(path)) return "campaign";
  return "other";
}

// Une source qui n'est pas une adresse : un fichier suivi par Git, et le titre
// qu'elle cite, s'il y en a un, dans ce fichier.
function checkFile(source: string, context: GuideContext, where: string, problems: string[]): void {
  const { path, anchor } = split(source);
  if (sourceKind(source) === "pull" || sourceKind(source) === "issue") {
    if (anchor !== undefined) problems.push(`${where}: an anchor (#${anchor}) only names a heading of a Markdown file, never a pull request or an issue`);
    return;
  }
  // Une source de candidates/ est un run qu'une configuration versionnée liste,
  // ou un fichier de ce run : ni candidates/ ni le dossier d'une configuration.
  if (sourceKind(source) === "candidate") {
    const run = RUN.exec(path)?.[1];
    if (run === undefined || !context.runs.has(run)) {
      problems.push(`${where}: the source ${path} is not a run of candidates/ that a configuration lists`);
      return;
    }
  }
  // Un dossier est versionné s'il contient un fichier suivi (le dossier d'un run).
  const directory = `${path.replace(/\/$/, "")}/`;
  if (!context.versioned.has(path) && ![...context.versioned].some((file) => file.startsWith(directory))) {
    problems.push(`${where}: the source ${path} is not versioned`);
    return;
  }
  if (anchor === undefined || sourceKind(path) === "campaign") return;
  if (!path.endsWith(".md") || !context.versioned.has(path)) problems.push(`${where}: an anchor (#${anchor}) only names a heading of a Markdown file`);
  else if (!headingAnchors(context.read(path)).includes(anchor)) problems.push(`${where}: ${path} has no heading #${anchor}`);
}

function checkRecommendation(recommendation: Recommendation, context: GuideContext, problems: string[]): void {
  const { model } = context;
  const where = `${recommendation.part}: recommendation ${recommendation.id}`;
  if (!IDENTIFIER.test(recommendation.id)) problems.push(`${where}: the identifier must match ${IDENTIFIER.source}`);
  if (recommendation.text === "") problems.push(`${where}: no sentence after the declaration`);
  const level = recommendation.level as Level;
  if (!Object.hasOwn(LEVEL_WORDING, level)) problems.push(`${where}: unknown level ${recommendation.level}`);
  const category = recommendation.category.replace("’", "'") as Category;
  if (!CATEGORIES.includes(category)) problems.push(`${where}: unknown category ${recommendation.category}`);
  // D1 : pas de choix d'outil en v1, à aucun niveau ; le cadrage n'est qu'une piste.
  if (category === "choix d'outil") problems.push(`${where}: a tool choice is refused at every level in v1`);
  if (category === "cadrage" && level !== "piste") problems.push(`${where}: framing is only a lead (piste) in v1`);
  if (level === "mesuré") {
    const [first = "", ...more] = recommendation.sources;
    if (sourceKind(split(first).path) !== "campaign" || more.some((source) => sourceKind(source) !== "candidate")) {
      problems.push(`${where}: a measured recommendation cites first a counted campaign of results/campaigns/, then runs of candidates/ only`);
    } else {
      const { path, anchor } = split(first);
      checkFile(path, context, where, problems);
      if (context.versioned.has(path) && path !== model.campaign.path) problems.push(`${where}: ${path} is not the campaign of the report (${model.campaign.path})`);
      if (model.demonstration) problems.push(`${where}: a measured recommendation cannot read a demonstration campaign`);
      if (model.statements !== "as-is") problems.push(`${where}: the perimeter of the campaign is not AS-IS`);
      // Rien vu n'est jamais un fait mesuré : ni campagne sans configuration,
      // ni configuration sans run.
      if (model.sections.length === 0) problems.push(`${where}: a measured recommendation reads no run: the campaign has no configuration`);
      for (const section of model.sections) if (runCount(section) === 0) problems.push(`${where}: a measured recommendation reads no run of ${section.label}`);
      if (anchor === undefined || !model.traps.some(({ id }) => id === anchor)) problems.push(`${where}: the key #${anchor ?? ""} is not a trap of the campaign`);
      for (const source of more) {
        checkFile(source, context, where, problems);
        const run = RUN.exec(split(source).path)?.[1];
        // Seuls les runs mesurés d'une section comptent : un run substitué,
        // hors de N, n'appuie pas un « mesuré » (relecture de #295, point 3).
        if (run !== undefined && !model.sections.some(({ profile }) => profile.runs.some(({ candidate }) => RUN.exec(candidate)?.[1] === run))) problems.push(`${where}: ${run} is not a counted run of a configuration of the campaign`);
      }
    }
    const said = word(fold(renderedText(recommendation.text)), MEASURED_WORDS.map(fold));
    if (said.length > 0) problems.push(`${where}: a measured sentence says no comparison and no quantity (${said.join(", ")})`);
  } else if (Object.hasOwn(ALLOWED, level)) {
    for (const source of recommendation.sources) {
      const kind = sourceKind(split(source).path);
      if (!ALLOWED[level as Exclude<Level, "mesuré">].includes(kind)) problems.push(`${where}: the source ${source} is not allowed for the level ${level}`);
      else checkFile(source, context, where, problems);
    }
  }
}

// Le texte écrit par l'auteur, quelle que soit sa catégorie déclarée, tel que
// la page l'affiche.
function checkText(markdown: string, where: string, context: GuideContext, framingAllowed: boolean, problems: string[]): void {
  const invisible = markdown.normalize("NFC").match(INVISIBLE) ?? [];
  if (invisible.length > 0) problems.push(`${where}: an invisible character is written (${invisible.map((character) => `U+${(character.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, "0")}`).join(", ")})`);
  for (const href of inlineLinks(markdown)) if (!safeHref(href)) problems.push(`${where}: a link only leads to an http(s) address or a relative path (${href})`);
  const text = renderedText(markdown);
  const folded = fold(text);
  const numbers = numbersIn(text);
  if (numbers.length > 0) problems.push(`${where}: a number is written by hand (${numbers.join(", ")})`);
  const names = namesIn(text, context.names);
  if (names.length > 0) problems.push(`${where}: the text names a tool, a model or a configuration (${names.join(", ")})`);
  const verbs = folded.match(PREFERENCE_VERBS) ?? [];
  if (verbs.length > 0) problems.push(`${where}: the verb « ${verbs.join(" », « ")} » recommends a choice`);
  const framing = text.match(FRAMING_WORDS) ?? [];
  if (!framingAllowed && framing.length > 0) problems.push(`${where}: framing words outside a framing lead (${framing.join(", ")})`);
}

export function guideProblems(parts: readonly GuidePart[], context: GuideContext): string[] {
  const problems: string[] = [];
  const expected = GUIDE_PARTS.map(({ file }) => file) as string[];
  for (const { file } of GUIDE_PARTS) if (!parts.some((part) => part.file === file)) problems.push(`${file} is missing: the guide has two parts`);
  for (const part of parts) if (!expected.includes(part.file)) problems.push(`${part.file} is not a part of the guide (${expected.join(", ")})`);
  const seen = new Map<string, string>();
  for (const part of parts) {
    const blocks = parse(part, problems);
    const title = GUIDE_PARTS.find(({ file }) => file === part.file)?.title;
    const first = blocks[0];
    if (title !== undefined && (first?.kind !== "text" || first.markdown !== `# ${title}`)) problems.push(`${part.file}: the part opens with the title « # ${title} »`);
    for (const [index, block] of blocks.entries()) {
      if (block.kind === "text") {
        const where = `${part.file}: « ${block.markdown.slice(0, 60)} »`;
        checkText(block.markdown, where, context, false, problems);
        // Après le titre, une introduction en un paragraphe ; ensuite, des
        // titres de section et des recommandations déclarées seulement : un
        // conseil ne s'écrit jamais sans niveau ni source.
        const heading = /^#{2,3} [^\n]+$/.test(block.markdown);
        const introduction = index === 1 && !block.markdown.startsWith("#") && !block.markdown.split("\n").some((line) => /^\s*([-*+]|\d+[.)])\s/.test(line));
        if (index > 0 && !heading && !introduction) problems.push(`${where}: advice outside a declared recommendation (after its introduction, a part has only headings and recommendations)`);
        continue;
      }
      const { recommendation } = block;
      checkRecommendation(recommendation, context, problems);
      const where = `${part.file}: recommendation ${recommendation.id}`;
      checkText(recommendation.text, where, context, recommendation.category === "cadrage" && recommendation.level === "piste", problems);
      const other = seen.get(recommendation.id);
      if (other !== undefined) problems.push(`${where}: the identifier is used twice (also in ${other})`);
      seen.set(recommendation.id, part.file);
      if (context.retired.includes(recommendation.id)) problems.push(`${where}: the identifier was retired and is never used again`);
    }
    if (part.file === "verifier.md" && !blocks.some((block) => block.kind === "recommendation" && block.recommendation.level === "observé")) problems.push(`${part.file}: « Vérifier » needs observed recommendations`);
  }
  return problems;
}

function sourceLink(source: string): string {
  const kind = sourceKind(source);
  if (kind === "pull" || kind === "issue") return link(source, `${kind === "pull" ? "PR" : "issue"} ${source.slice(source.lastIndexOf("/") + 1)}`);
  const { path, anchor } = split(source);
  if (anchor === undefined) return fileLink(path);
  if (path.endsWith(".md")) return link(`${REPOSITORY}/blob/main/${path}#${anchor}`, `${path}, « ${anchor} »`);
  return `${fileLink(path)}, clé <code>${escapeHtml(anchor)}</code>`;
}

// L'accès et le prix du modèle, avec son unité, sous le nom de la configuration.
function accessAndPrice(section: ReportSection): string {
  const { declared } = section;
  if (declared === undefined) return "";
  const price = priceRange(section);
  return `<br><span class="small">${escapeHtml(`accès : ${ACCESS_WORDING[declared.offer] ?? declared.offer}${price === undefined ? "" : ` ; prix du modèle : ${price} ${PRICE_UNIT}, ${PRICE_BASIS}`}`)}</span>`;
}

// k sur N du piège, pour chaque configuration de la campagne, dans l'ordre de
// la page publique ; un run non complet compte dans N, avec sa cause (B5).
function measuredFacts(model: ReportModel, trap: string): string {
  const rows = model.sections.map((section: ReportSection) => {
    const line = section.profile.traps.find((entry) => entry.trap === trap);
    if (line === undefined) throw new Error(`Configuration ${section.label} has no line for trap ${trap}`);
    const n = runCount(section);
    const causes = Object.entries(section.profile.notComplete)
      .map(([category, ids]) => ({ category: category as keyof typeof NOT_COMPLETE_WORDING, count: ids.filter((id) => line.notComplete.includes(id)).length }))
      .filter(({ count }) => count > 0)
      .map(({ category, count }) => `${NOT_COMPLETE_WORDING[category]} : ${count}`);
    // Comme la page publique (#294) : les corrigés avec perte de fidélité et
    // les non évaluables sont dits à côté de k sur N.
    const good = `${escapeHtml(`${line.fixedOrKept.length} sur ${n}`)}${line.fidelityLoss.length > 0 ? `, dont ${escapeHtml(`${line.fidelityLoss.length}`)} ${FIDELITY_LOSS_WORDING}` : ""}`;
    const unchecked = notEvaluableRuns(section, line).length;
    const bad = `${escapeHtml(`${line.notFixedOrLost.length} sur ${n}`)}${unchecked > 0 ? `, dont ${escapeHtml(`${unchecked}`)} ${NOT_EVALUABLE_WORDING}` : ""}`;
    return `<tr><th scope="row">${escapeHtml(toolTitle(section))}${accessAndPrice(section)}</th><td>${good}</td><td>${bad}</td><td>${escapeHtml(causes.length === 0 ? "aucun" : causes.join(" ; "))}</td></tr>`;
  });
  const family = model.traps.find(({ id }) => id === trap)?.family;
  const good = TRAP_STATE_WORDING[family === "to-fix" ? "fixed" : "kept"];
  const bad = TRAP_STATE_WORDING[family === "to-fix" ? "not-fixed" : "lost"];
  return [
    `<table><caption>${escapeHtml(TRAP_WORDING[trap]?.name ?? trap)}, par configuration</caption><thead><tr><th scope="col">Configuration</th><th scope="col">${escapeHtml(good)}</th><th scope="col">${escapeHtml(bad)}</th><th scope="col">Cause des runs non complets (comptés dans N)</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    `<p class="meta">Ce que couvrent ces chiffres : la migration d'une seule application ancienne, celle du banc (<code>fixtures/legacy-app</code>), en gardant ses écrans et son comportement (« AS-IS »), avec des accès gratuits ou un abonnement déjà payé (« budget nul », ADR 0012). Les mesures : ${fileLink(model.campaign.path)}. La version du banc : ${commitLink(model.benchCommit)}.</p>`,
  ].join("\n");
}

function renderRecommendation(recommendation: Recommendation, model: ReportModel): string {
  const level = recommendation.level as Level;
  const lead = level === "piste" ? (recommendation.category === "cadrage" ? " · Hypothèse, non testée" : " · Non testé") : "";
  const meta = `<p class="meta">${escapeHtml(LEVEL_WORDING[level])} · ${escapeHtml(recommendation.category)}${escapeHtml(lead)} · Source : ${recommendation.sources.map(sourceLink).join(", ")}</p>`;
  const facts = level === "mesuré" ? [warningReminder(), measuredFacts(model, split(recommendation.sources[0] as string).anchor as string)] : [];
  return [`<section id="${escapeHtml(recommendation.id)}">`, meta, `<p>${inline(recommendation.text)}</p>`, ...facts, "</section>"].join("\n");
}

// Une page par partie ; refuse tout le guide au premier manquement.
export function renderGuidePages(parts: readonly GuidePart[], context: GuideContext): Map<string, { title: string; html: string }> {
  const problems = guideProblems(parts, context);
  if (problems.length > 0) throw new GuideError(problems);
  const pages = new Map<string, { title: string; html: string }>();
  for (const part of parts) {
    const title = GUIDE_PARTS.find(({ file }) => file === part.file)?.title as string;
    const blocks = parse(part, []);
    const rendered = blocks.map((block) => (block.kind === "text" ? renderGuide(block.markdown, title).html : renderRecommendation(block.recommendation, context.model)));
    // La mise en garde vient juste avant la première recommandation mesurée,
    // sous le titre de sa section, donc avant tout chiffre (relecture externe
    // de #302).
    const isMeasured = (block: Block) => block.kind === "recommendation" && block.recommendation.level === "mesuré";
    const first = blocks.findIndex(isMeasured);
    if (first !== -1) rendered.splice(first, 0, measuredWarning(context.model));
    // Sous le titre, premier bloc de toute partie (guideProblems).
    rendered.splice(1, 0, notReadYet());
    const html = rendered.join("\n");
    pages.set(part.file, { title, html: `${html}\n${authorship()}` });
  }
  return pages;
}

// Le guide est versionné : son absence refuse la génération, jamais un guide
// vide (#294).
export function readGuideParts(root: string): GuidePart[] {
  const directory = join(root, GUIDE_SOURCES);
  if (!existsSync(directory)) throw new Error(`${GUIDE_SOURCES} is missing: the pages of the guide are generated from it`);
  return readdirSync(directory)
    .filter((file) => file.endsWith(".md"))
    .toSorted()
    .map((file) => ({ file, markdown: readFileSync(join(directory, file), "utf8") }));
}

export function readRetiredIds(root: string): string[] {
  const path = join(root, RETIRED_IDS);
  if (!existsSync(path)) throw new Error(`${RETIRED_IDS} is missing: a retired identifier is never used again`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${RETIRED_IDS} is not JSON: ${(error as Error).message}`);
  }
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string")) throw new Error(`${RETIRED_IDS} is not a list of identifiers`);
  return value;
}

const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

// Les noms que le texte de l'auteur n'écrit pas, tirés des données : outils,
// modèles (et toute suite d'au moins deux de leurs mots : « Flash Lite »),
// modèles annexes et servis, identifiants des configurations, en plus des
// fournisseurs connus.
export function guideNames(configurations: readonly Record<string, unknown>[], model: ReportModel): string[] {
  const tools = [
    ...configurations.flatMap((file) => [...strings(file.id), ...strings(file.tool)]),
    ...model.sections.flatMap(({ declared, profile }) => [profile.configuration.id, profile.configuration.tool, ...(declared === undefined ? [] : [declared.tool])]),
    ...Object.entries(TOOL_WORDING).flatMap(([id, text]) => [id, text.replace(/\s*\(.*\)$/, "")]),
  ];
  const models = [
    ...configurations.flatMap((file) => ["model", "apiModel", "annexModels", "servedModels"].flatMap((key) => strings(file[key]))),
    ...model.sections.flatMap(({ declared }) => (declared === undefined ? [] : [declared.model])),
  ];
  const pieces = models.flatMap((name) => {
    const words = nameWords(name);
    const found: string[] = [];
    for (let start = 0; start < words.length; start += 1) for (let end = start + 2; end <= words.length; end += 1) found.push(words.slice(start, end).join(" "));
    return found;
  });
  return [...new Set([...VENDOR_NAMES, ...tools, ...models, ...pieces])].filter((name) => nameWords(name).length > 0);
}

export function guideContext(root: string, model: ReportModel): GuideContext {
  const versioned = new Set(execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter((path) => path !== ""));
  const configurations = [...versioned]
    .filter((path) => /^results\/configurations\/[^/]+\.json$/.test(path) && existsSync(join(root, path)))
    .map((path) => JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, unknown>);
  const runs = new Set(configurations.flatMap((file) => [...strings(file.runs), ...strings(file.substituted)]).map((run) => run.replace(/\/$/, "")));
  return { model, versioned, read: (path) => readFileSync(join(root, path), "utf8"), names: guideNames(configurations, model), runs, retired: readRetiredIds(root) };
}
