// Fichiers attendus des protections du verdict (spec 07, points 2 et 3 ;
// #325) : comparés à l'octet, écrits par tests/verdict/write-expected.ts sur
// un arbre propre dont score/ est celui de main avant l'étape 7.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { declarationFacts } from "../../score/declaration-git.ts";
import { type HypothesisFile, readHypothesis } from "../../score/hypothesis.ts";
import { type ToolProfile, toolProfile } from "../../score/tool-profile.ts";
import { loadReportInputs, type ReportFile } from "../../report/load.ts";
import type { ReportInputs } from "../../report/model.ts";
import type { Configuration, StoppedRun } from "../../score/configuration.ts";
import { launchConditions } from "../../score/kit-campaign.ts";
import { AS_IS_CAMPAIGN } from "../../scripts/score-allowlist.ts";
import { COUNTED_STOP, type FixtureBase } from "./verdict-fixtures.ts";

// `main` avant l'étape 7 : le dernier commit avant le premier changement de
// score/ de l'étape 7, et l'arbre de score/ à ce commit.
export const PRE_STEP_7 = "47a7c0d309dd343e2491ec0561fd89b1d626ea6f";
export const EXPECTED_DIR = "tests/verdict/expected";
export const AS_IS_CONFIGURATIONS = ["claude-code-without-framing", "antigravity-cli-without-framing"] as const;

// La campagne AS-IS rejouée avec sa propre description, pas report/report.json,
// qui changera à l'étape 7 (revue de conception de #325, C1).
export const AS_IS_REPORT: ReportFile = {
  format: "report/1",
  campaign: AS_IS_CAMPAIGN,
  demonstrations: [],
  configurations: AS_IS_CONFIGURATIONS.map((id) => `results/configurations/${id}.json`),
  statements: "as-is",
};

export interface Provenance {
  // Commit de main avant l'étape 7, et arbre de score/ à ce commit : celui de
  // l'arbre où les fichiers attendus ont été écrits.
  preStep7: string;
  scoreTree: string;
  // Commit, à arbre propre, où les fichiers attendus ont été écrits.
  writtenAt: string;
  writtenBy: string;
}

export function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

// Comparaison à l'octet ; l'erreur nomme le premier octet différent.
export function sameBytes(expected: Buffer, actual: string, label: string): void {
  const bytes = Buffer.from(actual, "utf8");
  if (expected.equals(bytes)) return;
  let index = 0;
  while (index < expected.length && index < bytes.length && expected[index] === bytes[index]) index += 1;
  throw new Error(`${label} differs from its expected file at byte ${index} (expected ${expected.length} bytes, got ${bytes.length})`);
}

export function readExpected(root: string, name: string): Buffer {
  return readFileSync(join(root, EXPECTED_DIR, name));
}

export function gitTree(root: string, commitAndPath: string): string {
  return execFileSync("git", ["rev-parse", commitAndPath], { cwd: root, encoding: "utf8" }).trim();
}

export interface AsIsReplay {
  inputs: ReportInputs;
  configurations: Configuration[];
  profiles: ToolProfile[];
  declaration: HypothesisFile;
  facts: ReturnType<typeof declarationFacts>;
  stop: StoppedRun;
}

// La base des fixtures de verdict : la campagne AS-IS rejouée.
export function fixtureBase(replay: AsIsReplay): FixtureBase {
  return { campaign: AS_IS_CAMPAIGN, configurations: replay.configurations, declaration: replay.declaration, facts: replay.facts, stop: replay.stop };
}

export function replayAsIs(root: string): AsIsReplay {
  const inputs = loadReportInputs(root, AS_IS_REPORT);
  const configurations = inputs.configurations.flatMap((entry) => (entry.kind === "configuration" ? [entry.configuration] : []));
  return { inputs, configurations, profiles: configurations.map(toolProfile), declaration: readHypothesis(), facts: declarationFacts(root), stop: readCountedStop(root) };
}

interface InterruptionRecord {
  startedAt: string;
  stoppedAt: string;
  cause: "interrupted";
  signal: string;
  journal: { file: string; digest: string };
}

// L'arrêt compté des fixtures, lu dans le vrai relevé COUNTED_STOP comme
// score/configuration.ts lit un arrêt (checkedRecord) : durée du banc,
// cause, signal, conditions du conteneur et journal partiel, dont
// l'empreinte est contrôlée.
export function readCountedStop(root: string): StoppedRun {
  const record = JSON.parse(readFileSync(join(root, COUNTED_STOP, "interruption.json"), "utf8")) as InterruptionRecord & { container?: unknown; docker?: unknown };
  if (record.cause !== "interrupted") throw new Error(`${COUNTED_STOP} is not an interruption`);
  const text = readFileSync(join(root, COUNTED_STOP, record.journal.file), "utf8");
  const digest = `sha256:${createHash("sha256").update(text).digest("hex")}`;
  if (digest !== record.journal.digest) throw new Error(`The journal of ${COUNTED_STOP} has digest ${digest}, where ${record.journal.digest} is recorded`);
  const conditions = launchConditions(record);
  return {
    durationMs: Date.parse(record.stoppedAt) - Date.parse(record.startedAt),
    record: COUNTED_STOP,
    stoppedAt: record.stoppedAt,
    cause: record.cause,
    ...(conditions === undefined ? {} : { conditions }),
    signal: record.signal,
    journal: { path: `${COUNTED_STOP}/${record.journal.file}`, text },
  };
}
