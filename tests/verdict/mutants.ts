// Mutants du calcul du verdict, témoins des fixtures (spec 07, « Les trois
// protections du verdict », point 2 ; revue de conception de #325, B4) : un
// seuil ou un sens inversé dans score/hypothesis.ts ou score/tool-profile.ts.
//
// score/ n'est jamais touché : le fichier est copié dans un dossier
// temporaire, ses imports relatifs et son `import.meta.url` réécrits vers les
// vrais fichiers, la mutation appliquée, puis la copie importée. Une mutation
// dont le texte n'est pas trouvé exactement une fois fait échouer le témoin :
// il serait « non évaluable », jamais réussi.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { FixtureImplementation } from "./verdict-fixtures.ts";

export interface Mutant {
  file: "score/hypothesis.ts" | "score/tool-profile.ts";
  from: string;
  to: string;
}

export const MUTANTS: Record<string, Mutant> = {
  // Intervalles ouverts : deux intervalles qui se touchent ne se chevauchent plus.
  "open-interval": {
    file: "score/hypothesis.ts",
    from: "if (first.max < second.min) return",
    to: "if (first.max <= second.min) return",
  },
  // Soutenue et contredite échangées.
  "outcome-swapped": {
    file: "score/hypothesis.ts",
    from: 'framing.counted.length > tool.counted.length ? "supported" : framing.counted.length < tool.counted.length ? "contradicted"',
    to: 'framing.counted.length > tool.counted.length ? "contradicted" : framing.counted.length < tool.counted.length ? "supported"',
  },
  // Seuil : une égalité devient « soutenue ».
  "tie-supported": {
    file: "score/hypothesis.ts",
    from: 'framing.counted.length > tool.counted.length ? "supported"',
    to: 'framing.counted.length >= tool.counted.length ? "supported"',
  },
  // Sens de l'écart inversé.
  "direction-swapped": {
    file: "score/hypothesis.ts",
    from: 'if (first.max < second.min) return { status: "gap", higher: "second" };\n  if (second.max < first.min) return { status: "gap", higher: "first" };',
    to: 'if (first.max < second.min) return { status: "gap", higher: "first" };\n  if (second.max < first.min) return { status: "gap", higher: "second" };',
  },
  // Un indicateur non évaluable compte comme un écart.
  "not-evaluable-counted": {
    file: "score/hypothesis.ts",
    from: 'if (first === undefined || second === undefined) return { status: "not-evaluable" };',
    to: 'if (first === undefined || second === undefined) return { status: "gap", higher: "first" };',
  },
  // Seuil de l'indicateur des pièges : un piège conservé ne compte plus.
  "kept-not-counted": {
    file: "score/tool-profile.ts",
    from: 'return state === "fixed" || state === "fixed-with-fidelity-loss" || state === "kept";',
    to: 'return state === "fixed" || state === "fixed-with-fidelity-loss";',
  },
};

export function mutatedSource(root: string, mutant: Mutant): string {
  const path = join(root, mutant.file);
  const source = readFileSync(path, "utf8");
  const found = source.split(mutant.from).length - 1;
  if (found !== 1) throw new Error(`The mutation of ${mutant.file} finds its text ${found} times, where once is expected: the witness is not evaluable`);
  return source
    .replace(mutant.from, mutant.to)
    .replace(/((?:from|import)\s*\(?\s*)"(\.{1,2}\/[^"]+)"/g, (_, head: string, target: string) => `${head}${JSON.stringify(resolve(dirname(path), target))}`)
    .replaceAll("import.meta.url", JSON.stringify(pathToFileURL(path).href));
}

// L'implémentation du calcul avec un mutant : la copie mutée remplace le seul
// fichier qu'elle mute.
export async function mutantImplementation(root: string, mutant: Mutant, real: FixtureImplementation): Promise<FixtureImplementation & { dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "mb-mutant-"));
  const file = join(dir, mutant.file.replace("score/", ""));
  writeFileSync(file, mutatedSource(root, mutant));
  const module = (await import(pathToFileURL(file).href)) as Partial<FixtureImplementation>;
  if (mutant.file === "score/hypothesis.ts") return { ...real, dir, hypothesisVerdict: module.hypothesisVerdict as FixtureImplementation["hypothesisVerdict"] };
  return { ...real, dir, toolProfile: module.toolProfile as FixtureImplementation["toolProfile"] };
}
