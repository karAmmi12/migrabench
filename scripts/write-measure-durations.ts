// Job `measures` du workflow « Mesures » (#163) : écrit dans le résumé du job
// la durée de chaque job de mesures (`measures / <groupe>`), leur somme et le
// plus long (scripts/measure-durations.ts). Échoue si l'un d'eux n'a pas
// réussi : le job `measures` dit alors l'échec des mesures à scripts/ci-scope.ts.
//
// Environnement des Actions : GITHUB_REPOSITORY, GITHUB_RUN_ID,
// GITHUB_RUN_ATTEMPT, GITHUB_STEP_SUMMARY. gh lit GH_TOKEN.
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import { promisify } from "node:util";
import { durationsSummary, measureDurations, readEndedTimings } from "./measure-durations.ts";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

const path = `repos/${env("GITHUB_REPOSITORY")}/actions/runs/${env("GITHUB_RUN_ID")}/attempts/${env("GITHUB_RUN_ATTEMPT")}/jobs?per_page=100`;
const isMeasureJob = (name: string) => name.startsWith("measures / ");
// Un job de mesures sans heure de fin fait relire l'API (#293).
const timings = await readEndedTimings(async () => JSON.parse((await promisify(execFile)("gh", ["api", path])).stdout), isMeasureJob);
const durations = measureDurations(timings, isMeasureJob);
const summary = durationsSummary(durations);
console.log(summary);
appendFileSync(env("GITHUB_STEP_SUMMARY"), summary);
if (durations.unsuccessful.length > 0) {
  console.log(`::error::Jobs de mesures sans succès : ${durations.unsuccessful.join(", ")}.`);
  // exitCode plutôt que exit() : la sortie, écrite dans un pipe en CI, n'est pas tronquée.
  process.exitCode = 1;
}
