// Écrit les fichiers attendus des protections du verdict (#325) : les profils
// de la campagne AS-IS et les fixtures de verdict. Refuse un arbre modifié et
// un score/ autre que celui de main avant l'étape 7 : les fichiers attendus
// sont ceux du code d'avant (spec 07, « Les trois protections du verdict »).
//
//   node tests/verdict/write-expected.ts
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hypothesisVerdict } from "../../score/hypothesis.ts";
import { toolProfile } from "../../score/tool-profile.ts";
import { AS_IS_CAMPAIGN } from "../../scripts/score-allowlist.ts";
import { ROOT } from "../../shared/root.ts";
import { EXPECTED_DIR, gitTree, PRE_STEP_7, type Provenance, replayAsIs, serialize } from "./expected.ts";
import { runFixture, VERDICT_FIXTURES } from "./verdict-fixtures.ts";

const status = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
if (status !== "") throw new Error(`The tree is not clean:\n${status}`);
const scoreTree = gitTree(ROOT, `${PRE_STEP_7}:score`);
if (gitTree(ROOT, "HEAD:score") !== scoreTree) throw new Error(`score/ at HEAD is not score/ of main before step 7 (${PRE_STEP_7})`);

const replay = replayAsIs(ROOT);
const dir = join(ROOT, EXPECTED_DIR);
mkdirSync(join(dir, "as-is"), { recursive: true });
mkdirSync(join(dir, "fixtures"), { recursive: true });
for (const profile of replay.profiles) writeFileSync(join(dir, "as-is", `${profile.configuration.id}.json`), serialize(profile));
const base = { campaign: AS_IS_CAMPAIGN, configurations: replay.configurations, declaration: replay.declaration, facts: replay.facts };
for (const fixture of VERDICT_FIXTURES) writeFileSync(join(dir, "fixtures", `${fixture.name}.json`), serialize(runFixture(fixture, base, { toolProfile, hypothesisVerdict })));
const provenance: Provenance = { preStep7: PRE_STEP_7, scoreTree, writtenBy: "tests/verdict/write-expected.ts" };
writeFileSync(join(dir, "provenance.json"), serialize(provenance));
console.log(`Written under ${EXPECTED_DIR} at ${execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim()}`);
