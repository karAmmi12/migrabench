// Pile commune à tous les worktrees (#92, #102) : `npm test` la reconstruit,
// sous le verrou du banc, quand ses images ne viennent pas de cette copie du
// dépôt (#179). Le contrôle et la reconstruction sont injectés : aucun Docker.
import { describe, expect, it } from "vitest";
import { StackNotFromCopy } from "../oracle/stack-images.ts";
import { syncStack } from "../oracle/stack-sync.ts";

function harness(verifications: (Error | undefined)[]) {
  const calls: string[] = [];
  const queue = [...verifications];
  return {
    calls,
    options: {
      verify: async () => {
        calls.push("verify");
        const outcome = queue.shift();
        if (outcome !== undefined) throw outcome;
      },
      rebuild: async () => void calls.push("rebuild"),
      log: (line: string) => void calls.push(`log: ${line}`),
    },
  };
}

describe("syncStack", () => {
  it("leaves a stack built from this copy alone, without a message", async () => {
    const { calls, options } = harness([undefined]);

    expect(await syncStack(options)).toBe("unchanged");
    expect(calls).toEqual(["verify"]);
  });

  it("rebuilds a stack built from another copy, with a message that says so, then checks it again", async () => {
    const foreign = new StackNotFromCopy(["legacy image sha256:aa carries sha256:bb, this copy gives sha256:cc"]);
    const { calls, options } = harness([foreign, undefined]);

    expect(await syncStack(options)).toBe("rebuilt");

    expect(calls).toHaveLength(4);
    expect(calls[0]).toBe("verify");
    expect(calls[1]).toMatch(/^log: Stack not built from this copy of the repository: rebuilding it with npm run stack:up\./);
    expect(calls[1]).toContain("legacy image sha256:aa carries sha256:bb");
    expect(calls.slice(2)).toEqual(["rebuild", "verify"]);
  });

  it("fails when the rebuilt stack still does not come from this copy", async () => {
    const foreign = new StackNotFromCopy(["no legacy image, this copy gives sha256:cc"]);
    const { options } = harness([foreign, foreign]);

    await expect(syncStack(options)).rejects.toBeInstanceOf(StackNotFromCopy);
  });

  it("does not rebuild on any other error", async () => {
    const { calls, options } = harness([new Error("docker: command not found")]);

    await expect(syncStack(options)).rejects.toThrow("docker: command not found");
    expect(calls).toEqual(["verify"]);
  });
});
