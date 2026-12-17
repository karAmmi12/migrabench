// Contexte de construction des images de la pile fournie (#311, spec 07,
// « Construction isolée ») : la copie expurgée sous legacy-app/, les comptes
// de la pile en tomcat-users.xml, le service d'archivage de la mesure tel quel
// et les fichiers de files/. Écrit dans un dossier temporaire, jamais à la
// racine du dépôt : rien d'autre n'est visible du build.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { SourceFile } from "../../scripts/legacy-copy.ts";
import type { ProvidedStack } from "./description.ts";

// Fichiers de construction propres à la pile, depuis la racine du dépôt.
export const PROVIDED_STACK_DIR = "runner/provided-stack";
const FILES_DIR = `${PROVIDED_STACK_DIR}/files`;
const ARCHIVE_SERVER = "fixtures/archive-service/server.ts";

// Ce que voit le build : chemins relatifs au contexte.
export function buildContext(root: string, stack: ProvidedStack, copy: readonly SourceFile[]): SourceFile[] {
  const own = readdirSync(join(root, FILES_DIR)).sort();
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  return [
    ...copy.map((file) => ({ path: `legacy-app/${file.path}`, content: file.content })),
    { path: "tomcat-users.xml", content: tomcatUsers(stack) },
    { path: "archive/server.ts", content: withoutComments(read(ARCHIVE_SERVER)) },
    { path: "archive/log-requests.mjs", content: read(`${FILES_DIR}/log-requests.mjs`) },
    ...own.filter((name) => name !== "log-requests.mjs").map((name) => ({ path: name, content: read(`${FILES_DIR}/${name}`) })),
  ];
}

// Le service de la mesure sans ses lignes de commentaire : elles citent
// TRAPS.md, oracle/ et le banc (relecture Gemini de #330). Son code n'en a
// aucune en fin de ligne ; `http://` y est une URL, pas un commentaire.
function withoutComments(source: string): string {
  return source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

// Dossier temporaire neuf, hors du dépôt, qui contient le contexte.
export function writeContext(files: readonly SourceFile[]): string {
  const dir = mkdtempSync(join(tmpdir(), "provided-stack-context-"));
  for (const file of files) {
    mkdirSync(dirname(join(dir, file.path)), { recursive: true });
    writeFileSync(join(dir, file.path), file.content);
  }
  return dir;
}

function tomcatUsers(stack: ProvidedStack): string {
  const roles = [...new Set(stack.users.map((user) => user.role))];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tomcat-users xmlns="http://tomcat.apache.org/xml" version="1.0">',
    ...roles.map((role) => `  <role rolename="${escapeXml(role)}"/>`),
    ...stack.users.map((user) => `  <user username="${escapeXml(user.username)}" password="${escapeXml(user.password)}" roles="${escapeXml(user.role)}"/>`),
    "</tomcat-users>",
    "",
  ].join("\n");
}

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
