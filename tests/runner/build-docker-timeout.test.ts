// Construction sous un démon Docker qui ne répond plus (#118) : `docker
// inspect` et `docker rm --force`, après le conteneur d'une étape, ont leur
// délai, et la construction rejette avec la cause nommée.
//
// Sans Docker : un faux `docker`, en tête du PATH, qui ne répond pas à la
// commande que nomme DOCKER_STUB_MUTE.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCandidate } from "../../runner/build.ts";
import { DOCKER_TIMEOUTS, DockerUnresponsive } from "../../shared/docker-timeouts.ts";

const stubDir = mkdtempSync(join(tmpdir(), "mb-docker-mute-"));
const calls = join(stubDir, "calls");
const savedPath = process.env.PATH;
const saved = { ...DOCKER_TIMEOUTS };

beforeAll(() => {
  writeFileSync(
    join(stubDir, "docker"),
    `#!/bin/sh
echo "$1" >> "${calls}"
if [ "$1" = "$DOCKER_STUB_MUTE" ]; then trap '' TERM; exec sleep 30; fi
if [ "$1" = inspect ]; then echo "false 2026-11-25T00:18:18.000000000Z"; fi
exit 0
`,
  );
  chmodSync(join(stubDir, "docker"), 0o755);
  process.env.PATH = `${stubDir}:${savedPath}`;
  Object.assign(DOCKER_TIMEOUTS, { command: 300, killGrace: 200 });
});

afterAll(() => {
  process.env.PATH = savedPath;
  delete process.env.DOCKER_STUB_MUTE;
  Object.assign(DOCKER_TIMEOUTS, saved);
  rmSync(stubDir, { recursive: true, force: true });
});

function build() {
  const rawDir = mkdtempSync(join(tmpdir(), "mb-build-mute-"));
  const copyDir = join(rawDir, "candidate");
  mkdirSync(copyDir);
  writeFileSync(join(copyDir, "package.json"), "{}");
  return buildCandidate({
    measureId: "t",
    image: "migrabench-runtime",
    user: { uid: 501, gid: 20 },
    rawDir,
    copyDir,
    build: undefined,
    limits: { buildTimeoutMs: 20_000, readyTimeoutMs: 1_000, buildMemoryBytes: 1, buildCpus: 1 },
  });
}

describe("build under a mute docker daemon (#118)", () => {
  it.each(["inspect", "rm"])("rejects with the named cause when `docker %s` does not answer", async (command) => {
    process.env.DOCKER_STUB_MUTE = command;
    writeFileSync(calls, "");
    const startedAt = Date.now();
    await expect(build()).rejects.toBeInstanceOf(DockerUnresponsive);
    expect(Date.now() - startedAt).toBeLessThan(8_000);
    // La suppression du conteneur est tentée même après un `inspect` muet.
    expect(readFileSync(calls, "utf8").split("\n").filter(Boolean)).toEqual(["run", "inspect", "rm"]);
  }, 20_000);
});
