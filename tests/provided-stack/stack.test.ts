// Cycle de vie de la pile fournie (#311, spec 07, « La pile fournie »,
// « Cadrage ignoré, pile perdue ») : images vérifiées par leur identifiant,
// conteneurs neufs, refus hors budget si la pile n'est pas prête, « pile
// perdue » après l'agent, retrait, et restes retrouvés par leur label.
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDED_STACK_LABEL } from "../../runner/provided-stack/containers.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { leftovers, prepareLogDir, PROVIDED_IMAGES, removeStack, stackLost, startStack, type ContainerState, type StackDocker } from "../../runner/provided-stack/stack.ts";
import { ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const PREFIX = "agent-run-x-run-01";
const APP = `${PREFIX}-application`;
const ARCHIVE = `${PREFIX}-archivage`;
const launch = { prefix: PREFIX, network: `${PREFIX}-net`, logDir: "/tmp/log", limits: { application: { memoryBytes: 1, cpus: 1 }, archive: { memoryBytes: 1, cpus: 1 } } };
const frozen = { application: "sha256:app", archive: "sha256:arc" };

function fakeDocker({ ids = frozen as Record<string, string | undefined>, readyAfter = 0, runFails = false, states = {} as Record<string, ContainerState | undefined>, labeled = [] as string[] } = {}) {
  const calls: string[] = [];
  let probes = 0;
  const docker: StackDocker = {
    imageId: async (name) => ids[name === PROVIDED_IMAGES.application ? "application" : "archive"],
    run: async (args) => {
      calls.push(`run ${args[args.indexOf("--name") + 1]}`);
      return { code: runFails && calls.length === 2 ? 125 : 0, output: "" };
    },
    exec: async (container) => {
      calls.push(`exec ${container}`);
      probes++;
      return { code: probes > readyAfter * 2 ? 0 : 1, output: "" };
    },
    state: async (name) => (name in states ? states[name] : { running: true, oomKilled: false, networks: [launch.network] }),
    remove: async (name) => void calls.push(`remove ${name}`),
    labeled: async (label) => (label === PROVIDED_STACK_LABEL ? labeled : []),
    sleep: async () => void calls.push("sleep"),
  };
  return { docker, calls };
}

describe("life of the provided stack", () => {
  it("starts both containers from the frozen images and waits until they answer", async () => {
    const { docker, calls } = fakeDocker({ readyAfter: 2 });
    expect(await startStack(docker, stack, launch, frozen)).toEqual({ ok: true, names: [APP, ARCHIVE] });
    expect(calls.filter((call) => call.startsWith("run"))).toEqual([`run ${APP}`, `run ${ARCHIVE}`]);
    expect(calls.filter((call) => call === "sleep")).toHaveLength(2);
  });

  it("refuses an image other than the frozen one, before starting anything", async () => {
    const { docker, calls } = fakeDocker({ ids: { application: "sha256:other", archive: frozen.archive } });
    const result = await startStack(docker, stack, launch, frozen);
    expect(result).toMatchObject({ ok: false, problem: `Image ${PROVIDED_IMAGES.application} is sha256:other, not the frozen sha256:app` });
    expect(calls).toEqual([]);
  });

  it("refuses a missing image", async () => {
    const { docker } = fakeDocker({ ids: { application: frozen.application, archive: undefined } });
    expect(await startStack(docker, stack, launch, frozen)).toMatchObject({ ok: false, problem: `Image ${PROVIDED_IMAGES.archive} is not built` });
  });

  it("refuses a stack that does not start, and removes what it started", async () => {
    const { docker, calls } = fakeDocker({ runFails: true });
    expect(await startStack(docker, stack, launch, frozen)).toMatchObject({ ok: false, problem: `docker run of ${ARCHIVE} failed (125)` });
    expect(calls.filter((call) => call.startsWith("remove"))).toEqual([`remove ${APP}`, `remove ${ARCHIVE}`]);
  });

  it("refuses a stack that is not ready in time, and removes it", async () => {
    const { docker, calls } = fakeDocker({ readyAfter: 1000 });
    expect(await startStack(docker, stack, launch, frozen)).toMatchObject({ ok: false, problem: "The provided stack is not ready after 60 attempts, 2 s apart" });
    expect(calls.filter((call) => call.startsWith("remove"))).toEqual([`remove ${APP}`, `remove ${ARCHIVE}`]);
  });

  it("says the stack is lost when a container stopped or vanished during the agent", async () => {
    const stopped = fakeDocker({ states: { [ARCHIVE]: { running: false, oomKilled: true, finishedAt: "2026-12-15T10:00:00Z", networks: [] } } });
    expect(await stackLost(stopped.docker, [APP, ARCHIVE])).toEqual({ lost: true, detail: `${ARCHIVE} stopped at 2026-12-15T10:00:00Z (out of memory)` });
    const gone = fakeDocker({ states: { [APP]: undefined } });
    expect(await stackLost(gone.docker, [APP, ARCHIVE])).toEqual({ lost: true, detail: `${APP} is gone` });
    expect(await stackLost(fakeDocker().docker, [APP, ARCHIVE])).toEqual({ lost: false });
  });

  it("removes every container, even when one is already gone", async () => {
    const { docker, calls } = fakeDocker();
    await removeStack(docker, [APP, ARCHIVE]);
    expect(calls).toEqual([`remove ${APP}`, `remove ${ARCHIVE}`]);
  });

  it("finds containers left by a killed launch through their label", async () => {
    expect(await leftovers(fakeDocker({ labeled: [APP] }).docker)).toEqual([APP]);
    expect(await leftovers(fakeDocker().docker)).toEqual([]);
  });
  it("opens the folder of the access log to the users of the containers, whose uid differs from the host's (CI of #330)", () => {
    const dir = mkdtempSync(join(tmpdir(), "stack-log-"));
    try {
      expect(statSync(dir).mode & 0o777).toBe(0o700);
      prepareLogDir(dir);
      expect(statSync(dir).mode & 0o777).toBe(0o777);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
