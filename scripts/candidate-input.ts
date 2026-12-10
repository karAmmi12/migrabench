// Entrée `candidate` du workflow « Mesures » (#293). Vide : la référence,
// comme avant. Sinon, exactement `candidates/<configuration>/run-NN/candidate`,
// où la configuration est versionnée sous results/configurations/, le run est
// dans ses `runs`, et chaque dossier du chemin existe sans être un lien
// symbolique. La forme est vérifiée avant toute lecture de l'arbre : une
// valeur avec `..`, un chemin absolu ou un métacaractère du shell n'y passe pas.
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type CandidateInput = { kind: "reference" } | { kind: "run"; candidate: string; configuration: string; run: string };
export type CandidateInputResult = { ok: true; input: CandidateInput } | { ok: false; reason: string };

// Identifiant de configuration en kebab-case, comme ceux du dépôt.
const FORM = /^candidates\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(run-[0-9]{2})\/candidate$/;

export function checkCandidateInput(value: string, root: string): CandidateInputResult {
  if (value === "") return { ok: true, input: { kind: "reference" } };
  const match = FORM.exec(value);
  if (match === null) return { ok: false, reason: `The candidate must be empty (the reference) or exactly candidates/<configuration>/run-NN/candidate: ${JSON.stringify(value)}` };
  const [, configuration, run] = match as unknown as [string, string, string];

  const file = `results/configurations/${configuration}.json`;
  let runs: unknown;
  try {
    runs = (JSON.parse(readFileSync(join(root, file), "utf8")) as { runs?: unknown }).runs;
  } catch {
    return { ok: false, reason: `No versioned configuration ${file} for ${value}` };
  }
  const directory = `candidates/${configuration}/${run}`;
  if (!Array.isArray(runs) || !runs.includes(directory)) return { ok: false, reason: `${directory} is not in the runs of ${file}` };

  for (const path of ["candidates", `candidates/${configuration}`, directory, value]) {
    let stat;
    try {
      stat = lstatSync(join(root, path));
    } catch {
      return { ok: false, reason: `${value}: no directory ${path} in the tree` };
    }
    if (stat.isSymbolicLink()) return { ok: false, reason: `${value}: ${path} is a symbolic link` };
    if (!stat.isDirectory()) return { ok: false, reason: `${value}: ${path} is not a directory` };
  }
  return { ok: true, input: { kind: "run", candidate: value, configuration, run } };
}

// La valeur de MB_CANDIDATE, où le workflow pose l'entrée ; absente, vide.
export function candidateInputFromEnv(root: string, env: Readonly<Record<string, string | undefined>> = process.env): CandidateInputResult {
  return checkCandidateInput(env.MB_CANDIDATE ?? "", root);
}
