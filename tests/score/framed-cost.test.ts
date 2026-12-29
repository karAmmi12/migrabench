// Le lecteur de coût sur les vrais journaux des deux runs de contrôle cadrés
// (#315) : score/cost.ts n'a pas changé. Valeurs recoupées avec les PR #342
// (commit 81d26e98) et #343 (commit a32ab378), qui les lisent aussi dans
// gateway.jsonl.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentCost } from "../../score/cost.ts";
import { ROOT } from "../../shared/root.ts";

const cost = (tool: string, access: "subscription" | "api-key", run: string) => {
  const read = (file: string) => readFileSync(join(ROOT, "fixtures/control-runs", run, "provenance", file), "utf8");
  return agentCost(tool, { path: "session.jsonl", text: read("session.jsonl") }, { access, gateway: read("gateway.jsonl") });
};

describe("the cost of the framed control runs", () => {
  it("is read whole for Claude Code", () => {
    const { values, notMeasured } = cost("claude-code", "subscription", "claude-code-framed/20261229T141916Z");
    expect(values).toEqual({ durationMs: 1138207, durationApiMs: 1070798, inputTokens: 118, cacheCreationTokens: 231622, cacheReadTokens: 8203436, outputTokens: 165684, thinkingTokens: 64379, declaredCostUsd: 3.4039076 });
    expect(notMeasured).toEqual([]);
  });

  it("is read whole for Antigravity CLI, but for what the tool does not expose", () => {
    const { values, notMeasured } = cost("antigravity-cli", "api-key", "antigravity-cli-flash-lite-framed/20261229T144257Z");
    // 2 581 467 jetons en entrée, dont 2 422 106 lus en cache (#343).
    expect(values).toEqual({ durationMs: 623894, inputTokens: 2581467 - 2422106, cacheReadTokens: 2422106, outputTokens: 25314, thinkingTokens: 12473 });
    expect(notMeasured).toEqual(["not-exposed"]);
  });
});
