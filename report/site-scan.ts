// Scan de site/ (#240 ; spec de l'étape 6, « GitHub Pages », condition 5) :
// ni donnée personnelle ni secret dans les pages publiées.
//
// Motifs fixes : chemins personnels (`/Users/`, `/home/`), adresse
// électronique, préfixes de jetons (`sk-ant`, `AIza`, `ghp_`, `github_pat_`)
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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { SITE } from "./generate.ts";

export const MOTIFS = [
  "path /Users/",
  "path /home/",
  "email address",
  "prefix sk-ant",
  "prefix AIza",
  "prefix ghp_",
  "prefix github_pat_",
  "Bearer",
  "session name",
  "campaign account address",
] as const;
export type Motif = (typeof MOTIFS)[number];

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
  motif: string;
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

const FIXED: ReadonlyArray<readonly [Motif, Matcher]> = [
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
];

// Entités nommées qui donnent un caractère ASCII imprimable, relevées le
// 05/12 dans https://html.spec.whatwg.org/entities.json. Aucune ne donne une
// lettre, un chiffre ni `-` (`&hyphen;` et `&dash;` donnent U+2010).
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  AMP: "&", amp: "&", DiacriticalGrave: "`", grave: "`", GT: ">", gt: ">", Hat: "^", LT: "<", lt: "<", QUOT: '"', quot: '"',
  UnderBar: "_", lowbar: "_", VerticalLine: "|", verbar: "|", vert: "|", apos: "'", ast: "*", midast: "*", bsol: "\\", colon: ":",
  comma: ",", commat: "@", dollar: "$", equals: "=", excl: "!", lbrace: "{", lcub: "{", lbrack: "[", lsqb: "[", lpar: "(", num: "#",
  percnt: "%", period: ".", plus: "+", quest: "?", rbrace: "}", rcub: "}", rbrack: "]", rsqb: "]", rpar: ")", semi: ";", sol: "/",
};

const ENCODED = /&#([0-9]+);|&#[xX]([0-9a-fA-F]+);|&([A-Za-z]+);|%([0-9a-fA-F]{2})|\\u([0-9a-fA-F]{4})/g;

function codePoint(value: number, original: string): string {
  return value <= 0x10ffff ? String.fromCodePoint(value) : original;
}

/**
 * Le texte décodé une fois, en un seul passage : entités HTML numériques et
 * nommées (table ci-dessus), `%xx`, `\uXXXX`. Ce que le décodage produit n'est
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
  if (environment !== undefined && environment.sessionName === "") return { evaluable: false, reason: "the session name is empty" };
  if (environment !== undefined && environment.campaignAccount === "") return { evaluable: false, reason: "the campaign account address is empty" };
  const matchers: Array<readonly [Motif, Matcher]> = [
    ...FIXED,
    ...(environment === undefined
      ? []
      : ([
          // Sans la casse : capitalisé dans un texte, en minuscules dans un chemin.
          ["session name", caseless(environment.sessionName)],
          ["campaign account address", caseless(environment.campaignAccount)],
        ] as const)),
  ];
  const findings: Finding[] = [];
  for (const { path, text } of files) {
    text.split("\n").forEach((raw, index) => {
      const decoded = decodeOnce(raw);
      for (const [motif, matches] of matchers) {
        if (matches(raw)) findings.push({ path, line: index + 1, motif, decoded: false });
        else if (decoded !== raw && matches(decoded)) findings.push({ path, line: index + 1, motif, decoded: true });
      }
    });
  }
  return { evaluable: true, files: files.length, findings };
}

/** Tous les fichiers de site/, à toute profondeur et de toute extension, en UTF-8. */
export function readSite(root: string): SiteFile[] {
  const directory = join(root, SITE);
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({ path: relative(root, path).split("\\").join("/"), text: readFileSync(path, "utf8") }));
}

export function scanSite(root: string, environment?: ScanEnvironment): ScanResult {
  return scanFiles(readSite(root), environment);
}
