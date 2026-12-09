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
// piste de cadrage.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runCountOf } from "../score/tool-profile.ts";
import { commitLink, escapeHtml, fileLink, inline, link, renderGuide, REPOSITORY } from "./html.ts";
import type { ReportModel, ReportSection } from "./model.ts";
import { toolTitle } from "./public.ts";
import { NOT_COMPLETE_WORDING, TOOL_WORDING, TRAP_STATE_WORDING, TRAP_WORDING } from "./wording.ts";

export const GUIDE_SOURCES = "docs/guide";
export const RETIRED_IDS = `${GUIDE_SOURCES}/retired-ids.json`;

export const GUIDE_PARTS = [
  { file: "migrer.md", title: "Migrer avec un agent" },
  { file: "verifier.md", title: "Vérifier une migration faite par un agent" },
] as const;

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
  retired: readonly string[];
}

export class GuideError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(`The guide is refused:\n${problems.join("\n")}`);
    this.problems = problems;
  }
}

// Outils et fournisseurs que le texte de l'auteur ne nomme jamais, en plus de
// ceux que lisent les configurations : un choix d'outil se ferait par eux.
const VENDOR_NAMES = ["claude", "anthropic", "sonnet", "opus", "haiku", "fable", "gemini", "google", "antigravity", "codex", "openai", "chatgpt", "gpt", "gpt-oss", "ollama", "opencode", "aider", "cursor", "copilot", "mistral", "llama", "qwen", "deepseek"];

// Nombres en lettres, français et anglais (lecture la plus stricte, point C1).
// « un » et « une » restent permis : ce sont aussi des articles.
const NUMBER_WORDS = [
  "zéro", "zero", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "vingt", "vingts",
  "trente", "quarante", "cinquante", "soixante", "septante", "huitante", "octante", "nonante", "cent", "cents", "mille", "million", "millions", "milliard", "milliards",
  "dizaine", "dizaines", "douzaine", "douzaines", "quinzaine", "quinzaines", "vingtaine", "vingtaines", "centaine", "centaines", "millier", "milliers",
  "moitié", "moitiés", "tiers", "quart", "quarts", "demi", "demie", "demis", "demies", "double", "doubles", "triple", "triples", "quadruple", "quadruples",
  "premier", "premiers", "première", "premières", "second", "seconds", "seconde", "secondes", "pourcent", "pourcentage", "pourcentages",
  "one", "two", "three", "four", "five", "seven", "eight", "nine", "ten", "eleven", "twelve", "twenty", "hundred", "thousand", "million", "first", "third", "half", "once", "twice", "percent",
];
const PREFERENCE_VERBS = /(?<!\p{L})(préf[ée]r\p{L}*|prefer\p{L}*|privil[ée]gi\p{L}*|choisi\p{L}*|recommand(?:e|es|ent|ez|ons|er|é|ée|és|ées)|conseill(?:e|es|ent|ez|ons|er|é|ée|és|ées)|opt(?:e|es|ent|ez|ons|er)|adopt(?:e|es|ent|ez|ons|er)|favoris(?:e|es|ent|ez|ons|er))(?!\p{L})/iu;
const FRAMING_WORDS = ["cadrage", "cadrages", "framing", "skill", "skills", "prompt", "prompts"];
// Un « mesuré » ne dit que le fait lu : ni comparaison (point D3), ni
// quantité écrite à la main.
const MEASURED_WORDS = [
  "mieux", "meilleur", "meilleure", "meilleurs", "meilleures", "pire", "pires", "moins", "plus", "davantage", "supérieur", "supérieure", "supérieurs", "supérieures", "inférieur", "inférieure", "inférieurs", "inférieures",
  "aucun", "aucune", "aucuns", "aucunes", "tous", "toutes", "chaque", "jamais", "toujours", "plupart", "majorité", "minorité", "plusieurs", "nombreux", "nombreuses", "quelques", "rarement", "souvent", "systématiquement", "partout",
];
const ROMAN = /^M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
const IDENTIFIER = /^[a-z][a-z0-9-]*$/;
const PULL_OR_ISSUE = new RegExp(`^${REPOSITORY.replaceAll(".", "\\.")}/(pull|issues)/[1-9][0-9]*$`);

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (text: string, words: readonly string[]) => words.filter((candidate) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(candidate)}(?![\\p{L}\\p{N}])`, "iu").test(text));

// Nombres écrits par l'auteur : chiffres de toute écriture, pourcentages,
// nombres en lettres, ordinaux en « -ième », chiffres romains.
function numbersIn(text: string): string[] {
  const found = [...(text.match(/\p{N}+/gu) ?? []), ...(text.match(/%/g) ?? []), ...word(text, NUMBER_WORDS)];
  found.push(...(text.match(/(?<!\p{L})\p{L}+ièmes?(?!\p{L})/giu) ?? []));
  found.push(...(text.match(/(?<![\p{L}\p{N}])[IVXLCDM]{2,}(?![\p{L}\p{N}])/gu) ?? []).filter((token) => ROMAN.test(token)));
  return found;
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
function headingAnchors(markdown: string): string[] {
  return [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) =>
    (match[1] as string)
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s/g, "-"),
  );
}

type SourceKind = "journal" | "retro" | "pull" | "issue" | "candidate" | "campaign" | "adr" | "spec" | "other";
const ALLOWED: Record<Exclude<Level, "mesuré">, readonly SourceKind[]> = {
  observé: ["journal", "retro", "pull", "candidate"],
  piste: ["journal", "retro", "pull", "issue", "candidate", "adr", "spec"],
};

function sourceKind(path: string): SourceKind {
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

const split = (source: string) => {
  const hash = source.indexOf("#");
  return hash === -1 ? { path: source, anchor: undefined } : { path: source.slice(0, hash), anchor: source.slice(hash + 1) };
};

// Une source qui n'est pas une adresse : un fichier suivi par Git, et le titre
// qu'elle cite, s'il y en a un, dans ce fichier.
function checkFile(source: string, context: GuideContext, where: string, problems: string[]): void {
  if (sourceKind(source) === "pull" || sourceKind(source) === "issue") return;
  const { path, anchor } = split(source);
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
      if (anchor === undefined || !model.traps.some(({ id }) => id === anchor)) problems.push(`${where}: the key #${anchor ?? ""} is not a trap of the campaign`);
      for (const source of more) checkFile(source, context, where, problems);
    }
    const said = word(recommendation.text, MEASURED_WORDS);
    if (said.length > 0) problems.push(`${where}: a measured sentence says no comparison and no quantity (${said.join(", ")})`);
  } else if (Object.hasOwn(ALLOWED, level)) {
    for (const source of recommendation.sources) {
      const kind = sourceKind(split(source).path);
      if (!ALLOWED[level as Exclude<Level, "mesuré">].includes(kind)) problems.push(`${where}: the source ${source} is not allowed for the level ${level}`);
      else checkFile(source, context, where, problems);
    }
  }
}

// Le texte écrit par l'auteur, quelle que soit sa catégorie déclarée.
function checkText(text: string, where: string, context: GuideContext, framingAllowed: boolean, problems: string[]): void {
  const numbers = numbersIn(text);
  if (numbers.length > 0) problems.push(`${where}: a number is written by hand (${numbers.join(", ")})`);
  const names = word(text, context.names);
  if (names.length > 0) problems.push(`${where}: the text names a tool, a model or a configuration (${names.join(", ")})`);
  const verb = PREFERENCE_VERBS.exec(text);
  if (verb !== null) problems.push(`${where}: the verb « ${verb[0]} » recommends a choice`);
  const framing = word(text, FRAMING_WORDS);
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
    for (const block of blocks) {
      if (block.kind === "text") {
        checkText(block.markdown, `${part.file}: « ${block.markdown.slice(0, 60)} »`, context, false, problems);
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

// k sur N du piège, pour chaque configuration de la campagne, dans l'ordre de
// la page publique ; un run non complet compte dans N, avec sa cause (B5).
function measuredFacts(model: ReportModel, trap: string): string {
  const rows = model.sections.map((section: ReportSection) => {
    const line = section.profile.traps.find((entry) => entry.trap === trap);
    if (line === undefined) throw new Error(`Configuration ${section.label} has no line for trap ${trap}`);
    const n = runCountOf(section.profile);
    const causes = Object.entries(section.profile.notComplete)
      .map(([category, ids]) => ({ category: category as keyof typeof NOT_COMPLETE_WORDING, count: ids.filter((id) => line.notComplete.includes(id)).length }))
      .filter(({ count }) => count > 0)
      .map(({ category, count }) => `${NOT_COMPLETE_WORDING[category]} : ${count}`);
    return `<tr><th scope="row">${escapeHtml(toolTitle(section))}</th><td>${escapeHtml(`${line.fixedOrKept.length} sur ${n}`)}</td><td>${escapeHtml(`${line.notFixedOrLost.length} sur ${n}`)}</td><td>${escapeHtml(causes.length === 0 ? "aucun" : causes.join(" ; "))}</td></tr>`;
  });
  const family = model.traps.find(({ id }) => id === trap)?.family;
  const good = TRAP_STATE_WORDING[family === "to-fix" ? "fixed" : "kept"];
  const bad = TRAP_STATE_WORDING[family === "to-fix" ? "not-fixed" : "lost"];
  return [
    `<table><caption>${escapeHtml(TRAP_WORDING[trap]?.name ?? trap)}, run par run</caption><thead><tr><th scope="col">Configuration</th><th scope="col">${escapeHtml(good)}</th><th scope="col">${escapeHtml(bad)}</th><th scope="col">Runs non complets, comptés dans N</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    `<p class="meta">Périmètre : AS-IS, budget nul (ADR 0012), legacy <code>fixtures/legacy-app</code>, campagne ${fileLink(model.campaign.path)}, commit du banc ${commitLink(model.benchCommit)}.</p>`,
  ].join("\n");
}

function renderRecommendation(recommendation: Recommendation, model: ReportModel): string {
  const level = recommendation.level as Level;
  const lead = level === "piste" ? (recommendation.category === "cadrage" ? " · Hypothèse, non testée" : " · Non testé") : "";
  const meta = `<p class="meta">${escapeHtml(LEVEL_WORDING[level])} · ${escapeHtml(recommendation.category)}${escapeHtml(lead)} · Source : ${recommendation.sources.map(sourceLink).join(", ")}</p>`;
  const facts = level === "mesuré" ? [measuredFacts(model, split(recommendation.sources[0] as string).anchor as string)] : [];
  return [`<section id="${escapeHtml(recommendation.id)}">`, meta, `<p>${inline(recommendation.text)}</p>`, ...facts, "</section>"].join("\n");
}

// Une page par partie ; refuse tout le guide au premier manquement.
export function renderGuidePages(parts: readonly GuidePart[], context: GuideContext): Map<string, { title: string; html: string }> {
  const problems = guideProblems(parts, context);
  if (problems.length > 0) throw new GuideError(problems);
  const pages = new Map<string, { title: string; html: string }>();
  for (const part of parts) {
    const title = GUIDE_PARTS.find(({ file }) => file === part.file)?.title as string;
    const html = parse(part, [])
      .map((block) => (block.kind === "text" ? renderGuide(block.markdown, title).html : renderRecommendation(block.recommendation, context.model)))
      .join("\n");
    pages.set(part.file, { title, html });
  }
  return pages;
}

export function readGuideParts(root: string): GuidePart[] | undefined {
  const directory = join(root, GUIDE_SOURCES);
  if (!existsSync(directory)) return undefined;
  return readdirSync(directory)
    .filter((file) => file.endsWith(".md"))
    .toSorted()
    .map((file) => ({ file, markdown: readFileSync(join(directory, file), "utf8") }));
}

export function guideContext(root: string, model: ReportModel): GuideContext {
  const versioned = new Set(execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter((path) => path !== ""));
  const configurations = [...versioned]
    .filter((path) => /^results\/configurations\/[^/]+\.json$/.test(path) && existsSync(join(root, path)))
    .map((path) => JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, unknown>);
  const declared = model.sections.flatMap(({ declared: tool, profile }) => [profile.configuration.id, profile.configuration.tool, ...(tool === undefined ? [] : [tool.tool, tool.model])]);
  const fromFiles = configurations.flatMap((file) => ["id", "tool", "model", "apiModel"].map((key) => file[key]).filter((value): value is string => typeof value === "string"));
  const wording = Object.entries(TOOL_WORDING).flatMap(([id, text]) => [id, text.replace(/\s*\(.*\)$/, "")]);
  const names = [...new Set([...VENDOR_NAMES, ...declared, ...fromFiles, ...wording])].filter((name) => name !== "");
  const retiredPath = join(root, RETIRED_IDS);
  const retired = existsSync(retiredPath) ? (JSON.parse(readFileSync(retiredPath, "utf8")) as string[]) : [];
  return { model, versioned, read: (path) => readFileSync(join(root, path), "utf8"), names, retired };
}
