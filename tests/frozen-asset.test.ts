// Asset figé d'une Release (ADR 0009), ici la base OSV Maven de la mesure
// d'audit du legacy (#201) : vérifié par sa taille et son sha256.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { downloadFrozenAsset, verifyFrozenAsset } from "../shared/frozen-asset.ts";
import { sha256 } from "../shared/digest.ts";

const CONTENT = "frozen database";
const server = createServer((request, response) => {
  if (request.url === "/missing") return void response.writeHead(404).end();
  response.end(request.url === "/other" ? "another content!" : CONTENT);
});
let base: string;
const directories: string[] = [];

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.close();
  await Promise.all(directories.map((dir) => rm(dir, { recursive: true, force: true })));
});

async function target(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-frozen-"));
  directories.push(dir);
  return join(dir, "osv-scalibr", "Maven", "all.zip");
}

const expected = (path: string) => ({ url: `${base}${path}`, size: CONTENT.length, sha256: sha256(CONTENT) });

describe("a frozen asset", () => {
  it("is downloaded once, verified, then kept", async () => {
    const file = await target();
    expect(await downloadFrozenAsset(file, expected("/all.zip"), "OSV Maven database")).toBe("downloaded");
    expect(await readFile(file, "utf8")).toBe(CONTENT);
    expect(await downloadFrozenAsset(file, expected("/missing"), "OSV Maven database")).toBe("present");
  });

  it("is never kept when its content is not the expected one", async () => {
    const file = await target();
    await expect(downloadFrozenAsset(file, expected("/other"), "OSV Maven database")).rejects.toThrow("OSV Maven database");
    await expect(readdir(join(file, ".."))).resolves.toEqual([]);
    await expect(downloadFrozenAsset(file, expected("/missing"), "OSV Maven database")).rejects.toThrow("HTTP 404");
  });

  it("is refused when missing, of another size or of another digest", async () => {
    const file = await target();
    expect(await verifyFrozenAsset(file, expected("/all.zip"), "OSV Maven database")).toContain("missing");
    await downloadFrozenAsset(file, expected("/all.zip"), "OSV Maven database");
    await writeFile(file, "x");
    expect(await verifyFrozenAsset(file, expected("/all.zip"), "OSV Maven database")).toContain("1 bytes");
    await writeFile(file, "frozen databasX");
    expect(await verifyFrozenAsset(file, expected("/all.zip"), "OSV Maven database")).toContain("sha256");
  });
});
