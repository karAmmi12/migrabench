// Job « Provenance de la campagne » (#249, scripts/campaign-provenance.ts) :
// sur une PR qui ajoute une campagne `campaign/2` ou change son étalonnage ou
// son relevé d'exécutions, relève les exécutions par l'API GitHub, publie le
// relevé et la liste à reprendre (artefact), et refuse tant que le relevé
// versionné ne les confirme pas. Sur une PR qui ajoute un résultat
// d'étalonnage, le confronte à l'artefact de son exécution. Une PR qui ne
// touche ni l'un ni l'autre ne fait aucune requête.
// Variables : BASE_SHA et HEAD_SHA (la PR, extraite), GITHUB_REPOSITORY,
// GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, OUTPUT_DIR, GH_TOKEN.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { calibrationRunsPath, type CalibrationRunsDeclaration, type CalibrationSnapshot, checkCalibrationRuns, proposedAttempts, SNAPSHOT_SUFFIX } from "../score/calibration-runs.ts";
import { campaignCalibrationFacts, readRegularFile } from "../score/calibration-runs-git.ts";
import type { CampaignFile } from "../score/campaign-file.ts";
import { ScoreError } from "../score/input.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { ROOT } from "../shared/root.ts";
import {
  awaitHeadRun,
  calibrationResultProblems,
  changedPaths,
  CALIBRATIONS,
  CAMPAIGNS,
  campaignsToCheck,
  collectSnapshot,
  type Download,
  producerProblems,
  snapshotDifferences,
} from "./campaign-provenance.ts";
import { ghApi, ProvenanceUnavailable } from "./counted-provenance.ts";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} est requis`);
  return value;
}

const BASE_SHA = required("BASE_SHA");
const HEAD_SHA = required("HEAD_SHA");
const repository = required("GITHUB_REPOSITORY");
const outputDirectory = required("OUTPUT_DIR");

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const text = (path: string) => readRegularFile(ROOT, path);
const json = (path: string) => JSON.parse(text(path)) as Record<string, any>;

// Depuis la base commune.
const mergeBase = git("merge-base", BASE_SHA, HEAD_SHA).trim();
const changed = changedPaths(ROOT, mergeBase, HEAD_SHA, [CAMPAIGNS, CALIBRATIONS]);

const download: Download = async (runId, artifact) => {
  const directory = mkdtempSync(join(tmpdir(), "artifact-"));
  try {
    execFileSync("gh", ["run", "download", runId, "--repo", repository, "--name", artifact, "--dir", directory], { stdio: ["ignore", "ignore", "pipe"] });
    return new Map(readdirSync(directory).map((name) => [name, readFileSync(join(directory, name), "utf8")]));
  } catch (error) {
    console.log(`Artefact ${artifact} de l'exécution ${runId} non téléchargé : ${String((error as { stderr?: unknown }).stderr ?? error).trim()}`);
    return undefined;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const problems: string[] = [];
let examined = 0;

async function check(): Promise<void> {
  for (const file of changed.filter((path) => path.startsWith(CALIBRATIONS) && path.endsWith(".json") && existsSync(join(ROOT, path)))) {
    problems.push(...(await calibrationResultProblems(ghApi, download, repository, file, text(file))).map((problem) => `${file}: ${problem}`));
    examined++;
    console.log(`Résultat d'étalonnage confronté à son artefact : ${file}`);
  }

  const campaigns = existsSync(join(ROOT, CAMPAIGNS))
    ? readdirSync(join(ROOT, CAMPAIGNS)).filter((name) => name.endsWith(".json") && !name.endsWith(SNAPSHOT_SUFFIX)).map((name) => `${CAMPAIGNS}${name}`)
    : [];
  const atBase = (path: string) => {
    const listed = git("ls-tree", "--name-only", mergeBase, "--", path).trim();
    return listed === "" ? undefined : (JSON.parse(git("show", `${mergeBase}:${path}`)) as Record<string, any>);
  };

  const toCheck = campaignsToCheck(changed, campaigns, json, atBase);
  if (toCheck.length > 0) await awaitHeadRun(ghApi, repository, HEAD_SHA);

  for (const path of toCheck) {
    const campaign = json(path) as unknown as CampaignFile;
    const report = (problem: string) => problems.push(`${path}: ${problem}`);
    // Ancrés sur G2 s'il existe, sinon sur G1, comme le chargeur (#310, point 11).
    const facts = campaignCalibrationFacts(ROOT, campaign);
    if (facts === undefined) {
      report("no criteriaFreeze: the calibration runs have no start");
      continue;
    }
    const producedBy = { runId: required("GITHUB_RUN_ID"), attempt: Number(required("GITHUB_RUN_ATTEMPT")) };
    const fresh = await collectSnapshot(ghApi, repository, facts.frozenAt, producedBy, new Date().toISOString());

    // Le relevé de maintenant et la liste à reprendre dans le fichier de campagne.
    const snapshotPath = calibrationRunsPath(path);
    const freshText = `${JSON.stringify(fresh, null, 1)}\n`;
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(join(outputDirectory, basename(snapshotPath)), freshText);
    const calibration = existsSync(join(ROOT, campaign.calibration.file)) ? text(campaign.calibration.file) : undefined;
    const paths = calibration === undefined ? [] : ((JSON.parse(calibration) as any).environment?.calibrationInputs?.paths as string[] | undefined) ?? [];
    const fixes = (campaign.abandoned ?? []).map(({ fix }) => fix);
    try {
      const declaration: CalibrationRunsDeclaration = { snapshot: { file: snapshotPath, digest: cited(sha256(freshText)) }, attempts: proposedAttempts(fresh, facts, paths, fixes, "") };
      writeFileSync(join(outputDirectory, `${basename(path, ".json")}.calibration-runs-field.json`), `${JSON.stringify(declaration, null, 2)}\n`);
    } catch (error) {
      report((error as Error).message);
    }

    const declared = campaign.calibrationRuns;
    if (declared === undefined || !existsSync(join(ROOT, declared.snapshot.file))) {
      report(`no versioned calibration runs snapshot: version ${basename(snapshotPath)} of the artifact of this run, and its field`);
      continue;
    }
    const versionedText = text(declared.snapshot.file);
    const versioned = JSON.parse(versionedText) as CalibrationSnapshot;
    for (const problem of await producerProblems(ghApi, download, repository, basename(declared.snapshot.file), versionedText, versioned)) report(problem);
    for (const problem of snapshotDifferences(versioned, fresh, facts.frozenAt)) report(problem);
    try {
      // La même règle que le score, hors ligne, sur le relevé versionné.
      const reference = json(`${campaign.references[0]}/measure.json`);
      checkCalibrationRuns({
        declared,
        snapshot: { path: declared.snapshot.file, text: versionedText },
        calibration: { ...campaign.calibration, text: calibration ?? "" },
        inputsDigest: reference["environment"]?.limits?.calibration?.calibrationInputsDigest,
        fixes,
        admittedFixes: (campaign.admittedFixes ?? []).map(({ commit }) => commit),
        facts,
      });
    } catch (error) {
      report((error as Error).message);
    }
    examined++;
    console.log(`Exécutions d'étalonnage confrontées à l'API : ${path}`);
  }
}

try {
  await check();
} catch (error) {
  if (!(error instanceof ProvenanceUnavailable) && !(error instanceof ScoreError)) throw error;
  problems.push(`Provenance non évaluable, le contrôle échoue : ${error.message}`);
}

// Caractères qu'une commande de workflow GitHub encode dans un message.
const escape = (message: string) => message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
for (const problem of problems) console.log(`::error::${escape(problem)}`);
if (problems.length > 0) process.exitCode = 1;
else if (examined === 0) console.log(changed.length === 0 ? "La PR n'ajoute ni campagne ni résultat d'étalonnage : rien à vérifier." : `Rien à confronter à l'API parmi les fichiers changés : ${changed.join(", ")}.`);
