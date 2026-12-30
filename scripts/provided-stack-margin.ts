// Marge de mémoire de la pile fournie (#316, spec 07, « Mémoire et
// processeur » ; revue de conception, cas 9, validée par Karim le 30/12) : la
// VM, moins les limites des trois conteneurs, le pic de la passerelle et la
// part du système. Trois relevés de scripts/provided-stack-memory.ts au même
// commit, sur les images du kit ; le pire compte.
//
// Une marge positive ne prouve pas qu'aucun run ne manquera de mémoire : la
// protection reste l'arrêt de la campagne sur un arrêt pour mémoire.
//
// Usage : node scripts/provided-stack-margin.ts <relevé> <relevé> <relevé>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../runner/provided-stack/description.ts";
import { containerMemoryBytes } from "../score/kit-campaign.ts";
import { ROOT } from "../shared/root.ts";

export const READINGS = 3;
export const PROVIDED_STACK_IMAGES_FILE = "prompts/framing/provided-stack-images.json";

type Images = { application: string; archive: string };
type Limits = Record<"application" | "archive", { memoryBytes: number; cpus: number }>;

export interface MemoryReading {
  at: string;
  benchCommit: string;
  treeClean: boolean;
  images: Images;
  limits: Limits;
  vm: { totalBytes: number; systemBytes: number };
  oomKilled?: { application: boolean; archive: boolean };
  statuses: Record<string, number>;
  peaks: { gateway: number };
}

export function imagesProblem(found: { application?: string | undefined; archive?: string | undefined }, kit: Images): string | undefined {
  for (const service of ["application", "archive"] as const) {
    if (found[service] !== kit[service]) return `The image of ${service} is ${String(found[service])}, where the kit pins ${kit[service]} (${PROVIDED_STACK_IMAGES_FILE})`;
  }
  return undefined;
}

export function kitImages(root: string): Images {
  const { application, archive } = JSON.parse(readFileSync(join(root, PROVIDED_STACK_IMAGES_FILE), "utf8")) as Images;
  return { application, archive };
}

export function marginBytes({ vm, limits, peaks }: MemoryReading): number {
  return vm.totalBytes - containerMemoryBytes(vm.totalBytes) - limits.application.memoryBytes - limits.archive.memoryBytes - peaks.gateway - vm.systemBytes;
}

export type Margin = { ok: true; marginBytes: number; at: string } | { ok: false; reason: string };

function readingProblem(reading: MemoryReading, kit: { images: Images; limits: Limits }): string | undefined {
  const images = imagesProblem(reading.images, kit.images);
  if (images !== undefined) return images;
  for (const service of ["application", "archive"] as const) {
    if (reading.limits[service].memoryBytes !== kit.limits[service].memoryBytes || reading.limits[service].cpus !== kit.limits[service].cpus) return `the limits of ${service} are not those of the kit`;
  }
  if (!reading.treeClean) return "it is of a modified tree";
  if (reading.oomKilled === undefined || reading.oomKilled.application || reading.oomKilled.archive) return "a container was killed for memory, or its state was not read";
  const statuses = Object.keys(reading.statuses);
  if (statuses.some((status) => status.startsWith("5"))) return "the stack gave a 5xx answer";
  if ((reading.statuses["200"] ?? 0) === 0) return "the stack gave no answer 200: nothing was loaded";
  return undefined;
}

export function worstMargin(readings: readonly MemoryReading[], kit: { images: Images; limits: Limits }): Margin {
  if (new Set(readings.map(({ at }) => at)).size !== READINGS || readings.length !== READINGS) return { ok: false, reason: `The margin needs ${READINGS} distinct readings` };
  for (const reading of readings) {
    const problem = readingProblem(reading, kit);
    if (problem !== undefined) return { ok: false, reason: `Reading of ${reading.at}: ${problem}` };
  }
  const commits = [...new Set(readings.map(({ benchCommit }) => benchCommit))];
  if (commits.length > 1) return { ok: false, reason: `The readings are of several commits: ${commits.join(", ")}` };
  const [worst] = readings.map((reading) => ({ marginBytes: marginBytes(reading), at: reading.at })).toSorted((a, b) => a.marginBytes - b.marginBytes) as [{ marginBytes: number; at: string }];
  if (worst.marginBytes <= 0) return { ok: false, reason: `The worst margin is ${worst.marginBytes} bytes (reading of ${worst.at}): the stack does not fit` };
  return { ok: true, ...worst };
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (files.length !== READINGS) {
    console.error("Usage: node scripts/provided-stack-margin.ts <reading> <reading> <reading>");
    process.exit(2);
  }
  const readings = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as MemoryReading);
  for (const reading of readings) console.log(`${reading.at}: margin ${marginBytes(reading)} bytes, system ${reading.vm.systemBytes} bytes`);
  const { limits } = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
  const result = worstMargin(readings, { images: kitImages(ROOT), limits });
  console.log(result.ok ? `Worst margin: ${result.marginBytes} bytes (${((result.marginBytes / (readings[0] as MemoryReading).vm.totalBytes) * 100).toFixed(2)} % of the VM), reading of ${result.at}` : `Refused: ${result.reason}`);
  process.exit(result.ok ? 0 : 1);
}
