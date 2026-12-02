// Sonde des ressources du service `candidate` (#100), sous faux `docker` :
// elle lit le cgroup du conteneur à son démarrage puis à intervalles, relève
// `OOMKilled` à son arrêt, garde un relevé par conteneur, et n'échoue jamais
// quand le conteneur ne répond plus.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { candidateUsageProbe } from "../../runner/candidate-usage-probe.ts";

// cpu.stat et memory.peak relevés en CI par l'étalonnage (exécution
// 45509307133, relevé 1, étape `build`).
const USAGE = "tests/fixtures/ci45509307133/oracle-artifacts/calibration-20261124T232316Z-aeb3037-ci45509307133.1-1/reading-1/usage/build";

const workDir = mkdtempSync(join(tmpdir(), "mb-usage-probe-"));
const calls = join(workDir, "calls.log");
const originalPath = process.env.PATH;

// `alive` : le conteneur répond à `docker exec` ; `oom` : ce que rend
// `docker inspect` pour OOMKilled.
function fakeDocker({ alive, oom }: { alive: boolean; oom: string }): void {
  writeFileSync(
    join(workDir, "docker"),
    `#!/bin/sh
echo "$*" >> "${calls}"
case "$1" in
  exec) ${alive ? `cat "${USAGE}/cpu.stat" "${USAGE}/memory.peak"` : `echo "Error response from daemon: container is not running" >&2; exit 1`} ;;
  inspect) ${oom === "fail" ? "exit 1" : `echo ${oom}`} ;;
esac
`,
  );
  chmodSync(join(workDir, "docker"), 0o755);
}

beforeAll(() => {
  process.env.PATH = `${workDir}:${originalPath}`;
});

afterEach(() => rmSync(calls, { force: true }));

afterAll(() => {
  process.env.PATH = originalPath;
  rmSync(workDir, { recursive: true, force: true });
});

describe("candidateUsageProbe", () => {
  it("reads the cgroup of each container until it stops, then its OOMKilled", async () => {
    fakeDocker({ alive: true, oom: "false" });
    const probe = candidateUsageProbe({ intervalMs: 20 });

    probe.begin("first");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await probe.end();
    probe.begin("second");
    await probe.end();

    const [first, second] = probe.containers();
    expect(first).toMatchObject({ container: "first", oomKilled: false, peakMemoryBytes: 136634368, cpuSeconds: 0.893616, throttledPeriods: 0, throttledUsec: 0 });
    expect(first!.samples).toBeGreaterThanOrEqual(3);
    expect(second).toMatchObject({ container: "second", oomKilled: false, peakMemoryBytes: 136634368 });
    expect(readFileSync(calls, "utf8")).toContain("inspect --format {{.State.OOMKilled}} second");
  });

  it("records a container killed by its memory limit, even when its cgroup can no longer be read", async () => {
    fakeDocker({ alive: false, oom: "true" });
    const probe = candidateUsageProbe({ intervalMs: 20 });

    probe.begin("killed");
    await probe.end();

    expect(probe.containers()).toEqual([{ container: "killed", oomKilled: true, samples: 0 }]);
  });

  it("asserts nothing when the container cannot be inspected", async () => {
    fakeDocker({ alive: false, oom: "fail" });
    const probe = candidateUsageProbe({ intervalMs: 20 });

    probe.begin("gone");
    await probe.end();

    expect(probe.containers()).toEqual([{ container: "gone", oomKilled: false, samples: 0 }]);
  });

  it("refuses to start watching a container while the previous one is not ended", async () => {
    fakeDocker({ alive: true, oom: "false" });
    const probe = candidateUsageProbe({ intervalMs: 20 });

    probe.begin("first");
    expect(() => probe.begin("second")).toThrow("The usage of candidate container first was not ended before second started");
    await probe.end();
  });

  it("skips the last read of an interrupted measure, still asking OOMKilled", async () => {
    fakeDocker({ alive: true, oom: "true" });
    const probe = candidateUsageProbe({ intervalMs: 10_000 });

    probe.begin("interrupted");
    await new Promise((resolve) => setTimeout(resolve, 200));
    await probe.end({ immediately: true });

    expect(readFileSync(calls, "utf8").match(/^exec /gm)).toHaveLength(1);
    expect(probe.containers()).toMatchObject([{ container: "interrupted", oomKilled: true, samples: 1 }]);
  });

  it("stops reading once the container has stopped, and ignores an end without a start", async () => {
    fakeDocker({ alive: true, oom: "false" });
    const probe = candidateUsageProbe({ intervalMs: 10 });

    await probe.end();
    probe.begin("short");
    await probe.end();
    const callsAtEnd = readFileSync(calls, "utf8");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(readFileSync(calls, "utf8")).toBe(callsAtEnd);
    expect(probe.containers()).toHaveLength(1);
  });
});
