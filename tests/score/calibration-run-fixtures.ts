// Exécutions d'étalonnage pour les tests (#249), construites sur de vraies
// réponses de l'API (tests/fixtures/github-api/calibration-runs/PROVENANCE.md)
// et sur le vrai résultat d'étalonnage de l'exécution 47228518130
// (tests/fixtures/ci47228518130/PROVENANCE.md). Aucun étalonnage réparti en
// matrice n'a encore tourné en `workflow_dispatch` : le test qui en a besoin
// change l'événement et la branche de la vraie exécution (`asMainDispatch`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import type { CampaignInputs } from "../../score/campaign-file.ts";
import { type ApiRun, type CalibrationFacts, type CalibrationRunsDeclaration, type CalibrationSnapshot, proposedAttempts, SNAPSHOT_FORMAT } from "../../score/calibration-runs.ts";

const API = "tests/fixtures/github-api/calibration-runs";
export const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
export const apiFixture = <T>(name: string) => JSON.parse(read(`${API}/${name}`)) as T;

export const RESULT_FILE = "results/calibration/20261203T233524Z-083410e-ci47228518130.1-1.json";
export const RESULT_TEXT = read(`tests/fixtures/ci47228518130/${RESULT_FILE}`);

// Date de gel des tests : entre les numéros 165 (ancre) et 166.
export const FROZEN_AT = "2026-12-03T17:10:00Z";

export function snapshotRun(id: number): ApiRun {
  const { repository: _repository, run_started_at, updated_at: _updated, ...run } = apiFixture<ApiRun & { repository: unknown; run_started_at: string; updated_at: string }>(`run${id}-attempt1.json`);
  const { jobs } = apiFixture<{ jobs: { name: string; status: string; conclusion: string }[] }>(`jobs-run${id}-attempt1.json`);
  return { ...run, attempts: [{ run_attempt: 1, status: run.status, conclusion: run.conclusion, run_started_at, jobs: jobs.map(({ name, status, conclusion }) => ({ name, status, conclusion })) }] };
}

export const WINDOW = [47158525552, 47165507838, 47220776661, 47222035868, 47228518130, 47229093743, 47232420224, 47236142445, 47239388683, 47240447041];

export function realSnapshot(): CalibrationSnapshot {
  return { format: SNAPSHOT_FORMAT, takenAt: "2026-12-04T14:30:00Z", repository: "karAmmi12/migrabench", producedBy: { runId: "47300000000", attempt: 1 }, runs: WINDOW.map(snapshotRun) };
}

export function runNumbered(snapshot: CalibrationSnapshot, number: number): ApiRun {
  const found = snapshot.runs.find((run) => run.run_number === number);
  if (found === undefined) throw new Error(`No run ${number} in the fixture`);
  return found;
}

export function asMainDispatch(snapshot: CalibrationSnapshot, ...numbers: number[]): CalibrationSnapshot {
  for (const number of numbers) Object.assign(runNumbered(snapshot, number), { event: "workflow_dispatch", head_branch: "main" });
  return snapshot;
}

export const CALIBRATION = { file: RESULT_FILE, digest: cited(sha256(RESULT_TEXT)) };
export const INPUTS_DIGEST = (JSON.parse(RESULT_TEXT) as { environment: { calibrationInputs: { digest: string } } }).environment.calibrationInputs.digest;
export const CAMPAIGN_FILE = "results/campaigns/test.json";
export const SNAPSHOT_FILE = "results/campaigns/test.calibration-runs.json";

// La déclaration et les entrées d'une campagne qui retient l'exécution
// 47228518130, présentée en workflow_dispatch sur main.
export function campaignCalibration(): { declaration: CalibrationRunsDeclaration; inputs: NonNullable<CampaignInputs["calibrationRuns"]> } {
  const snapshot = asMainDispatch(realSnapshot(), 169);
  const text = JSON.stringify(snapshot);
  const facts: CalibrationFacts = { frozenAt: FROZEN_AT, sameInputs: () => true, descendsFrom: () => true, changesInputs: () => true, onMainLine: () => true };
  const declaration = { snapshot: { file: SNAPSHOT_FILE, digest: cited(sha256(text)) }, attempts: proposedAttempts(snapshot, facts, [], [], "not the first successful attempt on main") };
  return { declaration, inputs: { campaignPath: CAMPAIGN_FILE, snapshot: { path: SNAPSHOT_FILE, text }, calibrationText: RESULT_TEXT, facts } };
}
