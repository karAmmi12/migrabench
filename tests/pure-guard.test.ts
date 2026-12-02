// Garde du projet `pure` (#209) : un fichier hors de STACK_TESTS qui lance
// Docker ou joint la pile échoue, même s'il avale l'erreur. Témoins : un
// fichier propre passe, un faux `docker` à lui aussi. Les sondes sont lancées
// par le vrai Vitest, avec le vrai fichier de garde.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STACK_PORTS, STACK_TESTS } from "./stack-scope.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const PROBES = join(ROOT, "tests", "fixtures", "pure-guard");

function probe(file: string) {
  const run = spawnSync(process.execPath, [join(ROOT, "node_modules", "vitest", "vitest.mjs"), "run", "--root", PROBES, file], { cwd: PROBES, encoding: "utf8" });
  return { status: run.status, output: run.stdout + run.stderr };
}

describe("pure project guard", () => {
  it("fails a file that launches docker, naming the call", () => {
    const outcome = probe("docker.probe.ts");

    expect(outcome.status).not.toBe(0);
    expect(outcome.output).toContain("reached the real stack: docker ps");
  }, 60_000);

  it("fails a file that connects to a published port of the stack, even when it swallows the error", () => {
    const outcome = probe("stack-port.probe.ts");

    expect(outcome.status).not.toBe(0);
    expect(outcome.output).toContain("reached the real stack: connection to the stack, port 8080");
  }, 60_000);

  it("passes a file that uses neither", () => {
    expect(probe("clean.probe.ts").status).toBe(0);
  }, 60_000);

  it("passes a file that runs a docker of its own, which is not Docker", () => {
    expect(probe("own-docker.probe.ts").status).toBe(0);
  }, 60_000);

  it("keeps a list of ports that are the ones docker-compose.yml publishes", async () => {
    const { readFileSync } = await import("node:fs");
    const published = [...readFileSync(join(ROOT, "docker-compose.yml"), "utf8").matchAll(/"127\.0\.0\.1:(\d+):\d+"/g)].map((match) => Number(match[1]));

    expect([...STACK_PORTS].sort()).toEqual(published.sort());
  });
});

describe("tests that touch the stack", () => {
  it("lists only files and folders that exist", () => {
    for (const entry of STACK_TESTS) expect(existsSync(join(ROOT, entry.replace(/\/\*\*\/\*\.test\.ts$/, ""))), entry).toBe(true);
  });
});
