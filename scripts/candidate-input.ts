// Entrée `candidate` du workflow « Mesures » (#293). Vide : la référence,
// comme avant. Sinon, exactement `candidates/<configuration>/run-NN/candidate`,
// où la configuration est versionnée sous results/configurations/, le run est
// dans ses `runs`, et chaque dossier du chemin existe sans être un lien
// symbolique. La forme est vérifiée avant toute lecture de l'arbre : une
// valeur avec `..`, un chemin absolu ou un métacaractère du shell n'y passe pas.
//
// Une seule autre valeur (#316, spec 07, « Témoin de compte ») : le candidat du
// run du témoin de compte, terminé, aux conditions conformes et seul de son
// dossier. Il n'est jamais compté : le workflow compte ce qu'il mesure sur
// main, le témoin ne se mesure donc que depuis une autre branche.
//
// Ce fichier est surveillé entre G1 et G2 : sa version est épinglée dans
// scripts/score-allowlist.ts (PINNED_VERSIONS).
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../shared/digest.ts";

export type CandidateInput = { kind: "reference" } | { kind: "run"; candidate: string; configuration: string; run: string };
export type CandidateInputResult = { ok: true; input: CandidateInput } | { ok: false; reason: string };

// Identifiant de configuration en kebab-case, comme ceux du dépôt.
const FORM = /^candidates\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(run-[0-9]{2})\/candidate$/;
const WITNESS_ID = "claude-code-account-witness";
const WITNESS_DIRECTORY = `fixtures/control-runs/${WITNESS_ID}`;
const LAUNCH = /^[0-9]{8}T[0-9]{6}Z$/;
const WITNESS_FORM = new RegExp(`^${WITNESS_DIRECTORY}/([0-9]{8}T[0-9]{6}Z)/candidate$`);

export function checkCandidateInput(value: string, root: string): CandidateInputResult {
  if (value === "") return { ok: true, input: { kind: "reference" } };
  const launch = WITNESS_FORM.exec(value)?.[1];
  if (launch !== undefined) return checkWitness(value, launch, root);
  const match = FORM.exec(value);
  if (match === null) return { ok: false, reason: `The candidate must be empty (the reference), exactly candidates/<configuration>/run-NN/candidate, or ${WITNESS_DIRECTORY}/<launch>/candidate: ${JSON.stringify(value)}` };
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

  const problem = directoriesProblem(value, ["candidates", `candidates/${configuration}`, directory, value], root);
  if (problem !== undefined) return { ok: false, reason: problem };
  return { ok: true, input: { kind: "run", candidate: value, configuration, run } };
}

// Chaque dossier du chemin existe, sans être un lien symbolique.
function directoriesProblem(value: string, paths: readonly string[], root: string): string | undefined {
  for (const path of paths) {
    let stat;
    try {
      stat = lstatSync(join(root, path));
    } catch {
      return `${value}: no directory ${path} in the tree`;
    }
    if (stat.isSymbolicLink()) return `${value}: ${path} is a symbolic link`;
    if (!stat.isDirectory()) return `${value}: ${path} is not a directory`;
  }
  return undefined;
}

type Json = Record<string, unknown>;

function checkWitness(value: string, launch: string, root: string): CandidateInputResult {
  const refuse = (why: string): CandidateInputResult => ({ ok: false, reason: `${value}: ${why}` });
  const run = `${WITNESS_DIRECTORY}/${launch}`;
  const provenance = `${run}/provenance`;
  const problem = directoriesProblem(value, ["fixtures", "fixtures/control-runs", WITNESS_DIRECTORY, run, provenance, value], root);
  if (problem !== undefined) return { ok: false, reason: problem };
  // Un seul run terminé : un second serait relancé pour un autre résultat.
  const others = readdirSync(join(root, WITNESS_DIRECTORY)).filter((name) => LAUNCH.test(name) && name !== launch);
  if (others.length > 0) return refuse(`the witness has other finished runs (${others.join(", ")}): it is run once`);

  const read = (file: string): { text: string; value: Json } | undefined => {
    const path = join(root, provenance, file);
    try {
      if (!lstatSync(path).isFile()) return undefined;
      const text = readFileSync(path, "utf8");
      const parsed = JSON.parse(text) as unknown;
      return typeof parsed === "object" && parsed !== null ? { text, value: parsed as Json } : undefined;
    } catch {
      return undefined;
    }
  };
  const record = read("agent-run.json")?.value;
  if (record === undefined) return refuse("no readable provenance/agent-run.json");
  const expected: [string, unknown, string][] = [
    ["mode", record["mode"], "control"],
    ["configuration", record["configuration"], WITNESS_ID],
    ["run", record["run"], launch],
    ["outcome", (record["outcome"] as Json | undefined)?.["kind"], "run"],
  ];
  for (const [field, found, wanted] of expected) if (found !== wanted) return refuse(`its record gives ${field} ${String(found)}, where ${wanted} is expected`);

  const reference = record["conditions"] as Json | undefined;
  const conditions = read("conditions.json");
  if (reference?.["file"] !== "conditions.json" || conditions === undefined) return refuse("its record cites no readable conditions.json");
  if (cited(sha256(conditions.text)) !== reference["digest"]) return refuse("its conditions.json does not have the digest its record cites");
  const { configuration, launch: ofLaunch, outcome } = conditions.value;
  if (configuration !== WITNESS_ID || ofLaunch !== launch || outcome !== "conforming") return refuse("its reading of conditions is not the conforming one of this run");
  return { ok: true, input: { kind: "run", candidate: value, configuration: WITNESS_ID, run: launch } };
}

// La valeur de MB_CANDIDATE, où le workflow pose l'entrée ; absente, vide.
// Le témoin de compte se mesure depuis une branche autre que main.
export function candidateInputFromEnv(root: string, env: Readonly<Record<string, string | undefined>> = process.env): CandidateInputResult {
  const result = checkCandidateInput(env.MB_CANDIDATE ?? "", root);
  if (!result.ok || result.input.kind !== "run" || result.input.configuration !== WITNESS_ID) return result;
  const ref = env.GITHUB_REF ?? "";
  if (ref.startsWith("refs/heads/") && ref !== "refs/heads/main") return result;
  return { ok: false, reason: `${result.input.candidate}: the account witness is never counted, and is measured from a branch other than main only (GITHUB_REF ${JSON.stringify(ref)})` };
}
