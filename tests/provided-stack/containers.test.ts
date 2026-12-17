// Lancement des conteneurs de la pile fournie (#311, spec 07, « Séparation ») :
// neufs, sur le seul réseau du run, sans port publié, leurs valeurs passées une
// à une, jamais par `env_file` ni par héritage du shell, avec une limite de
// mémoire et de processeur, et le journal d'accès monté depuis l'hôte.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { containerRuns, PROVIDED_STACK_LABEL, type StackLaunch } from "../../runner/provided-stack/containers.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const launch: StackLaunch = {
  prefix: "agent-run-claude-code-with-framing-run-01",
  network: "agent-run-claude-code-with-framing-run-01-net",
  logDir: "/tmp/provided-stack-log-x",
  images: { application: "sha256:aaa", archive: "sha256:bbb" },
  limits: { application: { memoryBytes: 805306368, cpus: 1 }, archive: { memoryBytes: 134217728, cpus: 1 } },
};
const runs = () => containerRuns(stack, launch);
const values = (args: string[], flag: string) => args.flatMap((arg, index) => (args[index - 1] === flag ? [arg] : []));

describe("containers of the provided stack", () => {
  it("starts the application and the archive under their own names", () => {
    expect(runs().map((run) => run.name)).toEqual([`${launch.prefix}-application`, `${launch.prefix}-archivage`]);
    expect(runs().map((run) => values(run.args, "--network-alias"))).toEqual([["application"], ["archivage"]]);
  });

  it("puts each container on the run network only, with no published port", () => {
    for (const { args } of runs()) {
      expect(values(args, "--network")).toEqual([launch.network]);
      expect(args.filter((arg) => /^(-p|--publish|--publish-all|-P|--net=|--network=)/.test(arg))).toEqual([]);
    }
  });

  it("passes every value one by one, never from the shell nor from a file", () => {
    for (const { args } of runs()) {
      expect(args).not.toContain("--env-file");
      for (const value of values(args, "-e")) expect(value).toMatch(/^[A-Z_]+=.+/);
    }
    expect(values(runs()[0]!.args, "-e").sort()).toEqual([`ARCHIVE_TOKEN=${stack.archiveToken}`, `FROZEN_DATE=${stack.frozenDate}`]);
    expect(values(runs()[1]!.args, "-e").sort()).toEqual([`ARCHIVE_SALT=${stack.archiveSalt}`, `ARCHIVE_TOKEN=${stack.archiveToken}`]);
  });

  it("limits memory and processors of each container", () => {
    expect(runs().map((run) => [values(run.args, "--memory"), values(run.args, "--cpus")])).toEqual([
      [["805306368"], ["1"]],
      [["134217728"], ["1"]],
    ]);
  });

  it("mounts the access log from the host and labels the containers for --recover", () => {
    for (const { args } of runs()) {
      expect(values(args, "--mount")).toEqual([`type=bind,source=${launch.logDir},target=/var/log/acces`]);
      expect(values(args, "--label")).toEqual([`${PROVIDED_STACK_LABEL}=${launch.prefix}`]);
      expect(args).toContain("--detach");
    }
    expect(runs().map((run) => run.args.at(-1))).toEqual(["sha256:aaa", "sha256:bbb"]);
  });
});
