// Scan de site/ (#240 ; spec de l'étape 6, « GitHub Pages », condition 5) :
// ni donnée personnelle ni secret dans les pages publiées.
//
// Motifs (`patterns` dans le code) fixes : chemins personnels (`/Users/`,
// `/home/`), adresse électronique, préfixes de jetons (`sk-ant`, `AIza`, `ghp_`, `github_pat_`)
// et `Bearer`. Motifs lus dans l'environnement, par `npm run site:scan` sur
// la machine de la campagne : le nom de la session qui lance les runs et
// l'adresse du compte de campagne. Le test de CI n'applique que les motifs
// fixes : son utilisateur s'appelle `runner`.
//
// Le compte GitHub du dépôt n'est pas un motif : il est public et figure dans
// chaque lien vers le dépôt. Le nom civil de l'auteur non plus : il figure
// volontairement dans la licence (revue de conception de #240).
//
// Chaque ligne est lue en clair, puis décodée une fois comme un navigateur la
// rendrait : entités HTML, `%xx` des URL, `\uXXXX` du JSON ou du JavaScript.
// Une seule fois : un double encodage ne montre rien à la personne qui lit.
//
// Un constat donne le fichier, la ligne et le motif, jamais la valeur
// trouvée : les journaux de CI sont publics.
import { type Dirent, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { SITE } from "./generate.ts";


/** Valeurs des motifs lus dans l'environnement de la machine de la campagne. */
export interface ScanEnvironment {
  sessionName: string;
  campaignAccount: string;
}

export interface SiteFile {
  /** Chemin depuis la racine du dépôt, `site/…`. */
  path: string;
  text: string;
}

export interface Finding {
  path: string;
  line: number;
  pattern: Pattern;
  /** Vu seulement après le décodage. */
  decoded: boolean;
}

export type ScanResult = { evaluable: false; reason: string } | { evaluable: true; files: number; findings: Finding[] };

/** Recherche d'un motif dans une ligne. */
type Matcher = (line: string) => boolean;

const substring = (needle: string): Matcher => (line) => line.includes(needle);
const caseless = (needle: string): Matcher => {
  const lower = needle.toLowerCase();
  return (line) => line.toLowerCase().includes(lower);
};
// Partie locale non vide, `@`, domaine avec au moins un point et un TLD
// alphabétique. `@media` n'a pas de partie locale.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

// Une valeur entière qui est une adresse, au sens du motif ci-dessus : sans
// cela, chercher l'adresse du compte de campagne ne chercherait rien (#297,
// point 6).
const WHOLE_EMAIL = new RegExp(`^${EMAIL.source}$`);
export function isEmailAddress(value: string): boolean {
  return WHOLE_EMAIL.test(value);
}

const FIXED = [
  ["path /Users/", substring("/Users/")],
  ["path /home/", substring("/home/")],
  ["email address", (line) => EMAIL.test(line)],
  ["prefix sk-ant", substring("sk-ant")],
  ["prefix AIza", substring("AIza")],
  ["prefix ghp_", substring("ghp_")],
  ["prefix github_pat_", substring("github_pat_")],
  // Le nom du schéma d'authentification est insensible à la casse (RFC 9110,
  // section 11.1).
  ["Bearer", caseless("Bearer")],
] as const satisfies ReadonlyArray<readonly [string, Matcher]>;

// Motifs lus dans l'environnement, cherchés sans la casse : le nom de session
// peut être capitalisé dans un texte et en minuscules dans un chemin.
const ENVIRONMENT_PATTERNS = ["session name", "campaign account address"] as const;

export const PATTERNS = [...FIXED.map(([pattern]) => pattern), ...ENVIRONMENT_PATTERNS];
export type Pattern = (typeof FIXED)[number][0] | (typeof ENVIRONMENT_PATTERNS)[number];

// Entités nommées qui donnent un caractère ASCII imprimable, relevées le
// 05/12 dans https://html.spec.whatwg.org/entities.json. Aucune ne donne une
// lettre, un chiffre ni `-` (`&hyphen;` et `&dash;` donnent U+2010).
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  AMP: "&", amp: "&", DiacriticalGrave: "`", grave: "`", GT: ">", gt: ">", Hat: "^", LT: "<", lt: "<", QUOT: '"', quot: '"',
  UnderBar: "_", lowbar: "_", VerticalLine: "|", verbar: "|", vert: "|", apos: "'", ast: "*", midast: "*", bsol: "\\", colon: ":",
  comma: ",", commat: "@", dollar: "$", equals: "=", excl: "!", lbrace: "{", lcub: "{", lbrack: "[", lsqb: "[", lpar: "(", num: "#",
  percnt: "%", period: ".", plus: "+", quest: "?", rbrace: "}", rcub: "}", rbrack: "]", rsqb: "]", rpar: ")", semi: ";", sol: "/",
};

// Le `;` final est facultatif pour une entité numérique, obligatoire pour une
// entité nommée : ce que décode Chromium 159.0.8154.6 (sonde de #240 :
// `jeanne&#64example.org` donne une adresse, `&commatx` reste tel quel).
const ENCODED = /&#([0-9]+);?|&#[xX]([0-9a-fA-F]+);?|&([A-Za-z]+);|%([0-9a-fA-F]{2})|\\u([0-9a-fA-F]{4})/g;

function codePoint(value: number, original: string): string {
  return value <= 0x10ffff ? String.fromCodePoint(value) : original;
}

/**
 * Le texte décodé une fois, en un seul passage : entités HTML numériques, avec
 * ou sans `;`, et nommées de la table ci-dessus, `%xx`, `\uXXXX`. Ce que le décodage produit n'est
 * pas redécodé. Un `%xx` donne l'octet comme caractère : les motifs sont en
 * ASCII.
 */
export function decodeOnce(text: string): string {
  return text.replace(ENCODED, (match, decimal?: string, hex?: string, name?: string, percent?: string, unicode?: string) => {
    if (decimal !== undefined) return codePoint(Number.parseInt(decimal, 10), match);
    if (hex !== undefined) return codePoint(Number.parseInt(hex, 16), match);
    if (name !== undefined) return NAMED_ENTITIES[name] ?? match;
    return String.fromCharCode(Number.parseInt((percent ?? unicode) as string, 16));
  });
}

/** Scan des fichiers donnés ; les motifs d'environnement seulement s'il est donné. */
export function scanFiles(files: readonly SiteFile[], environment?: ScanEnvironment): ScanResult {
  if (files.length === 0) return { evaluable: false, reason: `no file read under ${SITE}/` };
  if (files.every(({ text }) => text === "")) return { evaluable: false, reason: `every file read under ${SITE}/ is empty` };
  if (environment !== undefined && environment.sessionName === "") return { evaluable: false, reason: "the session name is empty" };
  if (environment !== undefined && environment.campaignAccount === "") return { evaluable: false, reason: "the campaign account address is empty" };
  const matchers: Array<readonly [Pattern, Matcher]> = [
    ...FIXED,
    ...(environment === undefined
      ? []
      : ([
          ["session name", caseless(environment.sessionName)],
          ["campaign account address", caseless(environment.campaignAccount)],
        ] as const)),
  ];
  const findings: Finding[] = [];
  for (const { path, text } of files) {
    text.split("\n").forEach((raw, index) => {
      const decoded = decodeOnce(raw);
      for (const [pattern, matches] of matchers) {
        if (matches(raw)) findings.push({ path, line: index + 1, pattern, decoded: false });
        else if (decoded !== raw && matches(decoded)) findings.push({ path, line: index + 1, pattern, decoded: true });
      }
    });
  }
  return { evaluable: true, files: files.length, findings };
}

/**
 * Tous les fichiers de site/, à toute profondeur et de toute extension, en
 * UTF-8 ; à part, ce qui n'est ni un fichier ni un dossier (lien symbolique),
 * que le scan ne suit pas.
 */
export function readSite(root: string): { files: SiteFile[]; others: string[] } {
  const directory = join(root, SITE);
  if (!existsSync(directory)) return { files: [], others: [] };
  const entries = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory());
  const fromRoot = (entry: Dirent) => relative(root, join(entry.parentPath, entry.name)).split("\\").join("/");
  return {
    files: entries.filter((entry) => entry.isFile()).map((entry) => ({ path: fromRoot(entry), text: readFileSync(join(entry.parentPath, entry.name), "utf8") })),
    others: entries.filter((entry) => !entry.isFile()).map(fromRoot).toSorted(),
  };
}

/** Le scan de site/ ; non évaluable s'il contient ce que le scan ne lit pas. */
export function scanSite(root: string, environment?: ScanEnvironment): ScanResult {
  const { files, others } = readSite(root);
  if (others.length > 0) return { evaluable: false, reason: `not a regular file, not read: ${others.join(", ")}` };
  return scanFiles(files, environment);
}
