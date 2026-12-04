// Vraies sorties de la sonde de Codex CLI 0.174.0 derrière la passerelle du
// banc, contre un faux serveur de modèle (tests/fixtures/probe236-0.174.0/
// PROVENANCE.md). Les variantes des tests ne changent que ce qu'ils regardent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../shared/root.ts";

const read = (name: string) => readFileSync(join(ROOT, "tests/fixtures/probe236-0.174.0", name), "utf8");
export const CODEX_JOURNAL = read("session.jsonl");
export const GATEWAY_LOG = read("gateway.jsonl");
export const ROLLOUT = read("rollout.jsonl");
export const MODEL = "gpt-oss:20b";

type Line = Record<string, any>;
export const lines = (text: string): Line[] => text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Line);
export const jsonl = (list: readonly Line[]) => list.map((line) => `${JSON.stringify(line)}\n`).join("");
// Le journal de la passerelle, dont les requêtes au modèle sont changées.
export function gatewayWith(change: (request: Line) => Line | Line[] | undefined): string {
  return jsonl(lines(GATEWAY_LOG).flatMap((entry) => (entry["kind"] === "request" && entry["path"] === "/v1/responses" ? (change(structuredClone(entry)) ?? []) : entry)));
}
export function journalWithUsage(usage: Record<string, number>): string {
  return jsonl(lines(CODEX_JOURNAL).map((line) => (line["type"] === "turn.completed" ? { ...line, usage } : line)));
}
