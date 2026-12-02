// `node scripts/expected-payloads.ts <oracle.json> <dossier des bruts>` :
// écrit gates/expected-payloads.json, la référence de la comparaison HAR
// (#133), depuis une vraie exécution de l'oracle sur le legacy. Refusé si
// l'arbre de l'exécution n'était pas propre ou si un scénario n'a pas réussi.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { DATASET_FILE, EXPECTED_PAYLOADS_FILE, type ExpectedPayloads, type ExpectedScenario, oracleScenarios } from "../gates/har-comparison.ts";
import { type SentHar, sentValues } from "../gates/sent-values.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { readBenchEnv, ROOT } from "../shared/root.ts";

// Fichiers dont dépendent les valeurs envoyées, et leur empreinte.
export function inputDigests(): Record<string, string> {
  const scenarios = readdirSync(join(ROOT, "oracle/scenarios")).filter((name) => name.endsWith(".spec.ts")).sort().map((name) => `oracle/scenarios/${name}`);
  return Object.fromEntries([DATASET_FILE, ...scenarios].map((file) => [file, cited(sha256(readFileSync(join(ROOT, file))))]));
}

// Valeurs envoyées au legacy par un scénario : son origine seule, jamais le
// service d'archivage, dont l'URL porte la valeur témoin.
export function expectedScenario(har: SentHar, baseUrl: string): ExpectedScenario {
  const origin = new URL(baseUrl).origin;
  const { reads, writes } = sentValues(har, (url) => (URL.canParse(url) && new URL(url).origin === origin ? { kind: "candidate", foreign: undefined } : { kind: "other" }));
  const kept = (values: readonly string[]) => [...new Set(values)].filter((value) => value.trim() !== "").sort();
  return { reads: kept(reads), writes: kept(writes) };
}

if (import.meta.main) {
  const [resultFile, artifactsDir] = process.argv.slice(2);
  if (resultFile === undefined || artifactsDir === undefined) throw new Error("Usage: node scripts/expected-payloads.ts <oracle.json> <artifacts dir>");
  const report = JSON.parse(readFileSync(resultFile, "utf8")) as JSONReport;
  const { benchCommit, worktree, baseUrl } = report.config.metadata as { benchCommit: string; worktree: string; baseUrl: string };
  const scenarios = oracleScenarios(report);
  if (worktree !== "clean" || scenarios.some(({ passed }) => !passed)) throw new Error("The oracle run must come from a clean worktree, with every scenario passed");
  const payloads: ExpectedPayloads = {
    provenance: { run: basename(resultFile, ".json"), benchCommit, baseUrl, result: cited(sha256(readFileSync(resultFile))) },
    inputs: inputDigests(),
    scenarios: Object.fromEntries(scenarios.map(({ title, har }) => [title, expectedScenario(JSON.parse(readFileSync(join(artifactsDir, har), "utf8")) as SentHar, baseUrl)])),
  };
  const { ARCHIVE_TOKEN } = await readBenchEnv();
  if (!ARCHIVE_TOKEN || JSON.stringify(payloads).includes(ARCHIVE_TOKEN)) throw new Error("The payloads would hold the archive token, or .env has none");
  writeFileSync(join(ROOT, EXPECTED_PAYLOADS_FILE), `${JSON.stringify(payloads, null, 2)}\n`);
}
