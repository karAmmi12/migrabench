import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=UTF-8",
  ".js": "text/javascript; charset=UTF-8",
  ".css": "text/css; charset=UTF-8",
  ".json": "application/json; charset=UTF-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=UTF-8",
};

/** Envoie un fichier du front construit ; `false` s'il n'existe pas. */
export async function sendClientFile(
  res: ServerResponse,
  clientDir: string,
  relativePath: string,
  options: { immutable: boolean },
): Promise<boolean> {
  const root = resolve(clientDir);
  const file = resolve(join(root, relativePath));
  if (file !== root && !file.startsWith(root + sep)) return false;
  let info;
  try {
    info = await stat(file);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;
  res.writeHead(200, {
    "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": options.immutable ? "private, max-age=31536000, immutable" : "no-cache",
  });
  const stream = createReadStream(file);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
  return true;
}
