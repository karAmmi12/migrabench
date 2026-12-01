// Base OSV npm figée (#137) : vérification par taille et sha256, et
// téléchargement vers `<dossier>/osv-scalibr/npm/all.zip`, sur un petit
// fichier servi en local à la place de l'asset de la Release.
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { downloadOsvDb, osvDbFile, verifyOsvDb } from "../../gates/osv-db.ts";
import { sha256 } from "../../shared/digest.ts";

const CONTENT = "not a real zip, only bytes to digest\n";
let server: Server;
let base: string;
const dirs: string[] = [];

function descriptor(path: string, content = CONTENT) {
  return { url: `${base}${path}`, size: Buffer.byteLength(content), sha256: sha256(content) };
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-osv-db-"));
  dirs.push(dir);
  return dir;
}

beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === "/all.zip") return void response.end(CONTENT);
    if (request.url === "/redirect") return void response.writeHead(302, { location: "/all.zip" }).end();
    if (request.url === "/other.zip") return void response.end("other bytes of the same length here!\n");
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("osv-db", () => {
  it("places the database where osv-scanner looks for it in offline mode", () => {
    expect(osvDbFile("/db")).toBe("/db/osv-scalibr/npm/all.zip");
  });

  it("says why a database is refused: missing, of another size, of another digest", async () => {
    const dir = await temporaryDir();
    const file = osvDbFile(dir);
    expect(await verifyOsvDb(file, descriptor("/all.zip"))).toMatch(/^The OSV npm database is missing at /);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${CONTENT}x`);
    expect(await verifyOsvDb(file, descriptor("/all.zip"))).toMatch(/has \d+ bytes, expected \d+/);
    await writeFile(file, CONTENT.toUpperCase());
    expect(await verifyOsvDb(file, descriptor("/all.zip"))).toMatch(/has sha256 [0-9a-f]{64}, expected [0-9a-f]{64}/);
    await writeFile(file, CONTENT);
    expect(await verifyOsvDb(file, descriptor("/all.zip"))).toBeUndefined();
  });

  it("downloads, follows a redirect, verifies, then keeps a valid database without downloading it again", async () => {
    const dir = await temporaryDir();
    expect(await downloadOsvDb(dir, descriptor("/redirect"))).toBe("downloaded");
    expect(await readFile(osvDbFile(dir), "utf8")).toBe(CONTENT);
    expect(await downloadOsvDb(dir, { ...descriptor("/redirect"), url: `${base}/missing` })).toBe("present");
  });

  it("refuses a download of another digest, and leaves nothing behind", async () => {
    const dir = await temporaryDir();
    await expect(downloadOsvDb(dir, { ...descriptor("/all.zip"), url: `${base}/other.zip` })).rejects.toThrow(/has sha256/);
    await expect(downloadOsvDb(dir, { ...descriptor("/all.zip"), url: `${base}/missing` })).rejects.toThrow(/HTTP 404/);
    expect(await readdir(join(dir, "osv-scalibr", "npm"))).toEqual([]);
  });
});
