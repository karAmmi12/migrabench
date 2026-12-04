// Adaptateurs connus, par outil.
import type { AgentAdapter } from "./adapter.ts";
import { CLAUDE_CODE } from "./claude-code.ts";
import { CODEX } from "./codex.ts";

export const ADAPTERS: ReadonlyMap<string, AgentAdapter> = new Map([
  [CLAUDE_CODE.tool, CLAUDE_CODE],
  [CODEX.tool, CODEX],
]);
