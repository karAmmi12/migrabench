// Base OSV npm figée de la porte d'audit (ADR 0009, #137) : l'asset d'une
// Release du dépôt, vérifié par sa taille et son sha256 (gates/tools/osv/db.json),
// rangé là où osv-scanner le cherche en mode hors ligne :
// `<dossier>/osv-scalibr/npm/all.zip` (documentation d'osv-scanner 2.7.1,
// `docs/offline-mode.md`, avec `OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY`).
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

export interface OsvDbDescriptor {
  url: string;
  size: number;
  sha256: string;
}

export function osvDbFile(dir: string): string {
  return join(dir, "osv-scalibr", "npm", "all.zip");
}

async function streamSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

// Pourquoi la base est refusée, ou rien si elle est celle attendue.
export async function verifyOsvDb(path: string, expected: OsvDbDescriptor): Promise<string | undefined> {
  const stats = await stat(path).catch(() => undefined);
  if (stats === undefined || !stats.isFile()) return `The OSV npm database is missing at ${path}`;
  if (stats.size !== expected.size) return `The OSV npm database at ${path} has ${stats.size} bytes, expected ${expected.size}`;
  const digest = await streamSha256(path);
  if (digest !== expected.sha256) return `The OSV npm database at ${path} has sha256 ${digest}, expected ${expected.sha256}`;
  return undefined;
}

// Garde une base valide, sinon la télécharge à côté puis la met en place
// après vérification. Une base refusée ne reste jamais.
export async function downloadOsvDb(dir: string, expected: OsvDbDescriptor): Promise<"present" | "downloaded"> {
  const file = osvDbFile(dir);
  if ((await verifyOsvDb(file, expected)) === undefined) return "present";
  await mkdir(join(dir, "osv-scalibr", "npm"), { recursive: true });
  const part = `${file}.part`;
  try {
    const response = await fetch(expected.url, { redirect: "follow" });
    if (!response.ok || response.body === null) throw new Error(`Download of ${expected.url} failed: HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body as ReadableStream<Uint8Array>), createWriteStream(part));
    const problem = await verifyOsvDb(part, expected);
    if (problem !== undefined) throw new Error(problem);
    await rename(part, file);
    return "downloaded";
  } finally {
    await rm(part, { force: true });
  }
}
