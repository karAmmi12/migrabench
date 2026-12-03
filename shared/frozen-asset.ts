// Asset figé d'une Release du dépôt (ADR 0009) : téléchargé à côté, vérifié
// par sa taille et son sha256, puis mis en place. Ici la base OSV Maven de la
// mesure d'audit du legacy (#201). La base npm de la porte d'audit garde sa
// propre copie de cette règle (gates/osv-db.ts) : la fusionner relancerait le
// job « Mesures » pour un rangement.
import { createWriteStream, createReadStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

export interface FrozenAsset {
  url: string;
  size: number;
  sha256: string;
}

// Pourquoi le fichier est refusé, ou rien s'il est celui attendu.
export async function verifyFrozenAsset(path: string, expected: FrozenAsset, label: string): Promise<string | undefined> {
  const stats = await stat(path).catch(() => undefined);
  if (stats === undefined || !stats.isFile()) return `The ${label} is missing at ${path}`;
  if (stats.size !== expected.size) return `The ${label} at ${path} has ${stats.size} bytes, expected ${expected.size}`;
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  const digest = hash.digest("hex");
  return digest === expected.sha256 ? undefined : `The ${label} at ${path} has sha256 ${digest}, expected ${expected.sha256}`;
}

// Garde un fichier valide, sinon le télécharge. Un fichier refusé ne reste
// jamais en place.
export async function downloadFrozenAsset(path: string, expected: FrozenAsset, label: string): Promise<"present" | "downloaded"> {
  if ((await verifyFrozenAsset(path, expected, label)) === undefined) return "present";
  await mkdir(dirname(path), { recursive: true });
  const part = `${path}.part`;
  try {
    const response = await fetch(expected.url, { redirect: "follow" });
    if (!response.ok || response.body === null) throw new Error(`Download of ${expected.url} failed: HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body as ReadableStream<Uint8Array>), createWriteStream(part));
    const problem = await verifyFrozenAsset(part, expected, label);
    if (problem !== undefined) throw new Error(problem);
    await rename(part, path);
    return "downloaded";
  } finally {
    await rm(part, { force: true });
  }
}
