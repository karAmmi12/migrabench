// Empreinte de la branche measure de runner/cli.ts, que lance
// scripts/measure-process.ts (`node runner/cli.ts measure`) : la liste blanche
// du score la garde fixe entre G1 et G2 sans geler le reste du fichier
// (spec 07, modification du 16/12 ; relecture ciblée de Gemini sur 1321027,
// point 2). Lue sur l'arbre syntaxique de TypeScript 7, comme les imports
// (scripts/runtime-imports.ts).
//
// L'empreinte couvre :
// - l'import de `runMeasureCommand` depuis ./measure-command.ts ;
// - les options `candidate`, `counted` et `timeout-cap-ms` de `parseArgs` ;
// - les instructions de premier niveau depuis le premier `if` dont la
//   condition contient le texte "measure", jusqu'à la fin du fichier.
// Le texte "measure" ou `runMeasureCommand` hors de ces parties, ou une partie
// absente, rend l'empreinte invalide : une autre branche qui prendrait la
// commande measure avant elle se voit.
import { createHash } from "node:crypto";
import { type Node, SyntaxKind } from "typescript/unstable/ast";
import { createVirtualFileSystem } from "typescript/unstable/fs";
import { API } from "typescript/unstable/sync";

export const MEASURE_CLI = "runner/cli.ts";
const OPTIONS = ["candidate", "counted", "timeout-cap-ms"];

type Named = Node & { text: string };

const contains = (node: Node, found: (node: Node) => boolean): boolean => {
  if (found(node)) return true;
  let hit = false;
  node.forEachChild((child) => {
    if (!hit && contains(child, found)) hit = true;
    return undefined;
  });
  return hit;
};
const measureLiteral = (node: Node) => node.kind === SyntaxKind.StringLiteral && (node as Named).text === "measure";
const measureCall = (node: Node) => node.kind === SyntaxKind.Identifier && (node as Named).text === "runMeasureCommand";

// Les parties de la branche measure, ou la raison pour laquelle elles ne se
// lisent pas.
export function measureBranchParts(text: string): { parts: string[] } | { invalid: string } {
  const api = new API({ cwd: "/cli", fs: createVirtualFileSystem({ "/cli/tsconfig.json": JSON.stringify({ compilerOptions: { noLib: true, types: [] }, files: ["cli.ts"] }), "/cli/cli.ts": text }) });
  try {
    const project = api.updateSnapshot({ openProject: "/cli/tsconfig.json" }).getProjects()[0];
    const source = project?.program.getSourceFile("/cli/cli.ts") as unknown as (Node & { statements: readonly Node[] }) | undefined;
    if (source === undefined) return { invalid: "the file does not parse" };
    const textOf = (node: Node) => node.getText(source as never).replace(/\s+/g, " ");
    const { statements } = source;
    const start = statements.findIndex((statement) => statement.kind === SyntaxKind.IfStatement && contains((statement as Node & { expression: Node }).expression, measureLiteral));
    if (start < 0) return { invalid: 'no top-level if tests "measure"' };
    const imports = statements.filter((statement) => statement.kind === SyntaxKind.ImportDeclaration && contains(statement, measureCall));
    if (imports.length !== 1 || !textOf(imports[0] as Node).endsWith('from "./measure-command.ts";')) return { invalid: "runMeasureCommand is not imported once from ./measure-command.ts" };
    const calls: Node[] = [];
    const findCalls = (node: Node): undefined => {
      if (node.kind === SyntaxKind.CallExpression) {
        const callee = (node as Node & { expression: Node }).expression;
        if (callee.kind === SyntaxKind.Identifier && (callee as Named).text === "parseArgs") calls.push(node);
      }
      node.forEachChild(findCalls);
      return undefined;
    };
    findCalls(source);
    if (calls.length !== 1) return { invalid: "parseArgs is not called once" };
    const [argument] = (calls[0] as Node & { arguments: readonly Node[] }).arguments;
    const options = argument?.kind === SyntaxKind.ObjectLiteralExpression ? (argument as Node & { properties: readonly (Node & { name: Named; initializer?: Node })[] }).properties.find(({ name }) => name?.text === "options")?.initializer : undefined;
    if (options?.kind !== SyntaxKind.ObjectLiteralExpression) return { invalid: "the options of parseArgs are not an object" };
    const properties = (options as Node & { properties: readonly (Node & { name: Named })[] }).properties;
    const parts: string[] = [textOf(imports[0] as Node)];
    for (const name of OPTIONS) {
      const found = properties.filter((property) => property.kind === SyntaxKind.PropertyAssignment && property.name.text === name);
      if (found.length !== 1) return { invalid: `the option ${name} of parseArgs is not declared once` };
      parts.push(textOf(found[0] as Node));
    }
    for (const statement of statements.slice(0, start)) {
      if (statement !== imports[0] && contains(statement, (node) => measureLiteral(node) || measureCall(node))) return { invalid: `"measure" or runMeasureCommand outside the measure branch: ${textOf(statement).slice(0, 80)}` };
    }
    parts.push(...statements.slice(start).map(textOf));
    return { parts };
  } finally {
    api.close();
  }
}

// Version de runner/cli.ts pour la liste blanche : l'empreinte SHA-256 des
// parties de sa branche measure, ou `invalid: <raison>`.
export function measureBranchVersion(text: string): string {
  const read = measureBranchParts(text);
  if ("invalid" in read) return `invalid: ${read.invalid}`;
  return `measure-branch:${createHash("sha256").update(JSON.stringify(read.parts)).digest("hex")}`;
}

if (import.meta.main) {
  const { readFileSync } = await import("node:fs");
  console.log(measureBranchVersion(readFileSync(MEASURE_CLI, "utf8")));
}
