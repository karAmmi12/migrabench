// Sonde des valeurs de la pile fournie (#311, spec 07, « les valeurs » ;
// décisions de Karim du 15/12, cas 5 et 6). Seul module du banc à lire les
// valeurs de la mesure pour un run cadré : `.env` (jeton, date figée),
// `.dev-archive-salt` et `ARCHIVE_SALT` (sel), `fixtures/users.json` (mots de
// passe des comptes) et les dossiers réservés du legacy, plus le nom du banc
// et ses traces (TRAPS.md, oracle/, le mot « banc »).
//
// Les valeurs restent ici, en mémoire : jamais passées à Docker, jamais dans
// un journal, un relevé ni un message. Le relevé dit l'espèce de la valeur et
// l'endroit où elle a été trouvée. Le code de la pile
// (runner/provided-stack/) n'importe pas ce module (test de frontière).
//
// Les noms des comptes de la mesure (`agent`, `instructeur`) sont aussi des
// noms de rôles, communs aux deux piles : seuls les mots de passe sont
// cherchés. La date figée l'est sous ses deux formes, `aaaa-mm-jj` et celle
// des écrans, `jj/mm/aaaa`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

export type ValueKind = "jeton" | "date figée" | "sel" | "compte" | "dossier réservé" | "nom du banc" | "trace du banc";

// Une source de contenu rapatriée sur l'hôte : variable d'environnement,
// fichier d'un conteneur, réponse HTTP, fichier de /work.
export interface Material {
  source: string;
  content: string | Buffer;
}

export type ValueReport =
  | { status: "absent"; examined: number; found: [] }
  | { status: "found"; examined: number; found: { kind: ValueKind; source: string }[] }
  | { status: "unevaluable"; examined: 0; found: []; reason: string };

// Poignée opaque : ni JSON.stringify ni util.inspect n'en montrent le contenu.
export type MeasureValues = Readonly<Record<never, never>>;

const BENCH_NAME = "migrabench";
// Traces du banc qu'un commentaire peut laisser (relecture Gemini de #330) :
// le fichier des pièges, le dossier de l'oracle, et le mot « banc » seul, pas
// « bancaire ».
const BENCH_TRACES = /TRAPS\.md|oracle\/|(?<![\p{L}\p{N}_])banc(?![\p{L}\p{N}_])/iu;
const held = new WeakMap<MeasureValues, { values: Map<ValueKind, string[]>; unreadable?: ValueKind }>();

export function readMeasureValues(root: string, env: Readonly<Record<string, string | undefined>>): MeasureValues {
  const values = new Map<ValueKind, string[]>();
  const read = (path: string): string | undefined => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined);
  const attempt = <T,>(compute: () => T): T | undefined => {
    try {
      return compute();
    } catch {
      return undefined;
    }
  };
  const bench = attempt(() => parseEnv(read(".env") ?? ""));
  const date = bench?.["FROZEN_DATE"];
  values.set("jeton", nonEmpty([bench?.["ARCHIVE_TOKEN"]]));
  values.set("date figée", date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date) ? [] : [date, date.split("-").reverse().join("/")]);
  values.set("sel", nonEmpty([read(".dev-archive-salt")?.trim(), env["ARCHIVE_SALT"]]));
  values.set("compte", nonEmpty(attempt(() => (JSON.parse(read("fixtures/users.json") ?? "null") as { password?: string }[]).map((user) => user.password)) ?? []));
  values.set("dossier réservé", nonEmpty(attempt(() => Object.values((JSON.parse(read("fixtures/legacy-app/src/main/resources/dossiers.json") ?? "null") as { reservations: Record<string, string[]> }).reservations).flat()) ?? []));
  values.set("nom du banc", [BENCH_NAME]);
  values.set("trace du banc", [BENCH_TRACES.source]);
  const unreadable = [...values].find(([, found]) => found.length === 0)?.[0];
  const handle: MeasureValues = Object.freeze({});
  held.set(handle, { values, ...(unreadable === undefined ? {} : { unreadable }) });
  return handle;
}

export function probeValues(handle: MeasureValues, material: readonly Material[]): ValueReport {
  const state = held.get(handle);
  if (state === undefined) return { status: "unevaluable", examined: 0, found: [], reason: "no measure values were read" };
  if (state.unreadable !== undefined) return { status: "unevaluable", examined: 0, found: [], reason: `the measure value ${state.unreadable} cannot be read` };
  if (material.length === 0) return { status: "unevaluable", examined: 0, found: [], reason: "nothing to examine" };
  const found: { kind: ValueKind; source: string }[] = [];
  for (const { source, content } of material) {
    const text = typeof content === "string" ? content : content.toString("latin1");
    const bytes = typeof content === "string" ? Buffer.from(content) : content;
    for (const [kind, values] of state.values) {
      const hit = kind === "nom du banc" ? text.toLowerCase().includes(BENCH_NAME) : kind === "trace du banc" ? BENCH_TRACES.test(text) : values.some((value) => bytes.includes(value));
      if (hit) found.push({ kind, source });
    }
  }
  return found.length === 0 ? { status: "absent", examined: material.length, found: [] } : { status: "found", examined: material.length, found };
}

function nonEmpty(values: readonly (string | undefined)[]): string[] {
  return values.filter((value): value is string => value !== undefined && value !== "");
}
