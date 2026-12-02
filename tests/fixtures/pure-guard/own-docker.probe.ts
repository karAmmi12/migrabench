import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

// Un faux `docker` à lui, dans son propre PATH : ce n'est pas Docker.
it("runs its own fake docker", () => {
  const dir = mkdtempSync(join(tmpdir(), "mb-own-docker-"));
  writeFileSync(join(dir, "docker"), "#!/bin/sh\necho fake\n");
  chmodSync(join(dir, "docker"), 0o755);

  const run = spawnSync("docker", ["ps"], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: "utf8" });

  expect(run.stdout).toBe("fake\n");
});
