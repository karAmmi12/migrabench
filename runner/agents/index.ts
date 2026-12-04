// Adaptateurs connus, par outil.
import type { AgentAdapter } from "./adapter.ts";
import { ANTIGRAVITY_CLI } from "./antigravity-cli.ts";
import { CLAUDE_CODE } from "./claude-code.ts";
import { CODEX } from "./codex.ts";

export const ADAPTERS: ReadonlyMap<string, AgentAdapter> = new Map([
  [CLAUDE_CODE.tool, CLAUDE_CODE],
  [CODEX.tool, CODEX],
  [ANTIGRAVITY_CLI.tool, ANTIGRAVITY_CLI],
]);
