// Banc d'essai du lanceur de campagne (scripts/launch-phase-d.ts), exécuté
// pour de vrai : `gh`, et `git` sauf dans un dépôt jetable, sont de faux
// exécutables en tête du PATH (tests/support/fake-cli.mjs), qui rejouent un
// état scénarisé.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";

const FAKE = fileURLToPath(new URL("fake-cli.mjs", import.meta.url));
export const BENCH = "c".repeat(40);
export const OTHER = "d".repeat(40);
export const AS_IS = "prompts/as-is/campaign.json";
export const FRAMING = "prompts/framing/campaign.json";
export type Json = Record<string, unknown>;
export type Call = string[];
export interface FakeState extends Json {
  calls?: Call[];
  runs?: Json[];
}

export const kitCitation = (path: string, root = ROOT) => ({ path, digest: cited(sha256(readFileSync(join(root, path)))) });
export const AS_IS_KIT = kitCitation(AS_IS);

// Un dossier de travail : les faux exécutables, l'état, et le journal (hors du
// dépôt). `repository` : un dépôt jetable (tests/support/test-order.ts), dont
// le lanceur tourne avec le vrai `git`.
export function sandbox(state: FakeState, repository?: { root: string; benchCommit: string }) {
  const dir = mkdtempSync(join(tmpdir(), "launch-phase-d-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  for (const tool of repository === undefined ? ["gh", "git"] : ["gh"]) {
    writeFileSync(join(bin, tool), `#!/bin/sh\nMB_FAKE_TOOL=${tool} exec "${process.execPath}" "${FAKE}" "$@"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const stateFile = join(dir, "state.json");
  const bench = repository?.benchCommit ?? BENCH;
  writeFileSync(stateFile, JSON.stringify({ git: { head: bench, originMain: bench, porcelain: "" }, ...state }));
  const journal = join(dir, "journal.json");
  const run = (...args: string[]) => {
    const result = spawnSync(process.execPath, [join(repository?.root ?? ROOT, "scripts/launch-phase-d.ts"), ...args], {
      encoding: "utf8",
      // Un lanceur qui attendrait ses 65 s réelles est coupé.
      timeout: 20_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MB_FAKE_STATE: stateFile, MB_PHASE_D_SPACING_MS: "0", MB_PHASE_D_POLL_MS: "0", MB_PHASE_D_RETRY_MS: "0", MB_PHASE_D_GH_TIMEOUT_MS: "2000" },
    });
    return { status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr };
  };
  const readState = () => JSON.parse(readFileSync(stateFile, "utf8")) as FakeState;
  return {
    dir,
    journal,
    run,
    state: readState,
    setState: (change: (state: FakeState) => void) => {
      const next = readState();
      change(next);
      writeFileSync(stateFile, JSON.stringify(next));
    },
    readJournal: () => JSON.parse(readFileSync(journal, "utf8")) as { benchCommit: string; spacingMs: number; launches: Json[] },
    writeJournal: (value: unknown) => writeFileSync(journal, JSON.stringify(value)),
  };
}

export const dispatches = (state: FakeState) => (state.calls ?? []).filter((call) => call[0] === "gh" && call[1] === "workflow" && call[2] === "run");
export const candidateOf = (call: Call) => call.find((arg) => arg.startsWith("candidate="))?.slice("candidate=".length) ?? "";
