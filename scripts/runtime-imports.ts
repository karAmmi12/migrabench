// Imports à l'exécution des fichiers que surveille la liste blanche du score
// (spec 07, « Les trois protections du verdict », modification du 16/12 ;
// relecture Gemini de #329, point 3), lus sur l'arbre syntaxique de
// TypeScript (TypeScript 7, `typescript/unstable/sync`), jamais par une
// expression régulière : toute forme d'import ou de réexport statique est
// suivie.
//
// - Suivis : `import … from`, `import "…"`, `export … from`, `export * from`,
//   et `import("…")` d'un texte littéral. Un `import type` ou un
//   `export type … from` entier n'existe plus à l'exécution : il n'est pas
//   suivi. Un import dont seuls certains noms sont des types reste suivi
//   (`verbatimModuleSyntax` le garde comme `import {} from`).
// - Refusés dans un fichier surveillé : un `import()` non littéral, tout
//   `createRequire` (le seul `require` d'un module ES), un
//   `import … = require()`, et tout import
//   relatif vers un fichier qui n'est pas un `.ts` (données, JavaScript) :
//   leur cible ne se lit pas sur l'arbre syntaxique.
// - Un import nu (`ajv`, `@playwright/test`) est un paquet npm : il est
//   relevé, et ses entrées de package-lock.json sont surveillées. `node:…`
//   est un module de Node.
import { existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { API } from "typescript/unstable/sync";
import { type Node, SyntaxKind } from "typescript/unstable/ast";

export interface RuntimeClosure {
  // Fichiers du dépôt atteints, racines comprises, triés.
  files: string[];
  // Paquets npm importés par ces fichiers, triés.
  packages: string[];
  // Formes d'import refusées, une ligne par occurrence : `<fichier>: <forme>`.
  refusals: string[];
}

interface FileImports {
  modules: string[];
  packages: string[];
  refusals: string[];
}

type Literal = Node & { text: string };
const isLiteral = (node: Node | undefined): node is Literal => node !== undefined && (node.kind === SyntaxKind.StringLiteral || node.kind === SyntaxKind.NoSubstitutionTemplateLiteral);

// Nom du paquet d'un import nu : `@scope/nom` ou `nom`, sans sous-chemin.
export function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] as string);
}

function fileImports(file: string, source: Node): FileImports {
  const found: FileImports = { modules: [], packages: [], refusals: [] };
  const target = (specifier: string) => {
    if (specifier.startsWith("node:")) return;
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      if (!specifier.endsWith(".ts")) found.refusals.push(`${file}: imports ${specifier}, which is not a .ts file`);
      else found.modules.push(normalize(join(dirname(file), specifier)));
      return;
    }
    if (specifier.startsWith("/") || specifier.startsWith("file:") || specifier.startsWith("#") || specifier === "." || specifier === "..") {
      found.refusals.push(`${file}: imports ${specifier}, which is neither relative nor a package`);
      return;
    }
    found.packages.push(packageName(specifier));
  };
  const visit = (node: Node): void => {
    switch (node.kind) {
      case SyntaxKind.ImportDeclaration: {
        const declaration = node as Node & { importClause?: { isTypeOnly: boolean }; moduleSpecifier: Node };
        if (declaration.importClause?.isTypeOnly !== true && isLiteral(declaration.moduleSpecifier)) target(declaration.moduleSpecifier.text);
        break;
      }
      case SyntaxKind.ExportDeclaration: {
        const declaration = node as Node & { isTypeOnly: boolean; moduleSpecifier?: Node };
        if (!declaration.isTypeOnly && isLiteral(declaration.moduleSpecifier)) target(declaration.moduleSpecifier.text);
        break;
      }
      case SyntaxKind.ImportEqualsDeclaration:
        found.refusals.push(`${file}: import = require()`);
        break;
      case SyntaxKind.CallExpression: {
        const call = node as Node & { expression: Node; arguments: readonly Node[] };
        if (call.expression.kind === SyntaxKind.ImportKeyword) {
          const [argument] = call.arguments;
          if (call.arguments.length === 1 && isLiteral(argument)) target(argument.text);
          else found.refusals.push(`${file}: import() of a computed module`);
        }
        break;
      }
      case SyntaxKind.Identifier: {
        const { text } = node as Literal;
        if (text === "createRequire") found.refusals.push(`${file}: createRequire`);
        break;
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

// Fermeture des imports à l'exécution de `roots`, chemins relatifs à `root`,
// lus dans le programme de son tsconfig.json.
export function runtimeClosure(root: string, roots: readonly string[]): RuntimeClosure {
  const api = new API({ cwd: root });
  try {
    const project = api.updateSnapshot({ openProject: join(root, "tsconfig.json") }).getProjects()[0];
    if (project === undefined) throw new Error(`No TypeScript project in ${root}/tsconfig.json`);
    const seen = new Set<string>();
    const packages = new Set<string>();
    const refusals: string[] = [];
    const queue = [...roots];
    while (queue.length > 0) {
      const file = queue.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      if (!existsSync(join(root, file))) throw new Error(`${file} is imported and does not exist`);
      const source = project.program.getSourceFile(join(root, file));
      if (source === undefined) throw new Error(`${file} is not in the TypeScript program of tsconfig.json: its imports cannot be read`);
      const imports = fileImports(file, source as unknown as Node);
      queue.push(...imports.modules);
      for (const name of imports.packages) packages.add(name);
      refusals.push(...imports.refusals);
    }
    return { files: [...seen].toSorted(), packages: [...packages].toSorted(), refusals: refusals.toSorted() };
  } finally {
    api.close();
  }
}
