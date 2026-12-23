// `node scripts/rejudge-skills.ts` : rejuge toutes les tentatives de l'agent
// auteur, dans l'ordre, par le contrôle corrigé (#313, revue de conception, cas
// 3 ; décision de Karim du 23/12). Aucun agent n'est lancé et aucun skill n'est
// touché : le nouveau verdict s'écrit dans rejudgement.json, à côté de
// record.json, qui reste tel quel.
//
// Le contrôle doit être commité avant : un arbre modifié est refusé, et le
// verdict cite le commit et les empreintes du contrôle.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cited, sha256 } from "../shared/digest.ts";
import { ROOT } from "../shared/root.ts";
import { admissibility, type Refusal } from "./skill-admissibility.ts";
import { ATTEMPTS, CONTROL_FILES, filesOf, SKILL_NAMES, type Verdict } from "./write-skills.ts";

export const REJUDGEMENT_FILE = "rejudgement.json";
interface Judged {
  verdict: Verdict;
  control: Record<string, string>;
  digests: Record<string, string>;
}
export interface Rejudgement {
  verdict: Verdict;
  refusals: Refusal[];
  previous: { verdict: Verdict; control: Record<string, string> };
  control: Record<string, string>;
}

const digest = (text: string) => cited(sha256(text));

/** Le nouveau verdict d'une tentative ; ses skills sont ceux du relevé, sinon erreur. */
export function rejudge(root: string, attempt: string): Rejudgement {
  const record = JSON.parse(readFileSync(join(root, ATTEMPTS, attempt, "record.json"), "utf8")) as Judged;
  const { texts } = filesOf(join(root, ATTEMPTS, attempt, "work"));
  const recorded = Object.entries(record.digests).filter(([file]) => file.startsWith("work/"));
  if (recorded.length !== Object.keys(texts).length) throw new Error(`Attempt ${attempt} no longer has the files of its record`);
  for (const [file, expected] of recorded) if (digest(texts[file.slice("work/".length)] ?? "") !== expected) throw new Error(`${file} of attempt ${attempt} is not the one of its record`);
  const control = Object.fromEntries(CONTROL_FILES.map((file) => [file, digest(readFileSync(join(root, file), "utf8"))]));
  // Seul un verdict du contrôle se rejuge : les autres jugent la session.
  const judged = record.verdict === "admissible" || record.verdict === "refused";
  const refusals = judged ? admissibility(texts, SKILL_NAMES) : [];
  const verdict = !judged ? record.verdict : refusals.length > 0 ? "refused" : "admissible";
  return { verdict, refusals, previous: { verdict: record.verdict, control: record.control }, control };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  if (git("status", "--porcelain") !== "") throw new Error("The tree is modified: commit the control first");
  const attempts = readdirSync(join(ROOT, ATTEMPTS)).toSorted();
  for (const attempt of attempts) if (existsSync(join(ROOT, ATTEMPTS, attempt, REJUDGEMENT_FILE))) throw new Error(`Attempt ${attempt} is already judged again`);
  const benchCommit = git("rev-parse", "HEAD");
  // Toutes jugées avant la première écriture.
  for (const [attempt, result] of attempts.map((name) => [name, rejudge(ROOT, name)] as const)) {
    const out = join(ATTEMPTS, attempt, REJUDGEMENT_FILE);
    writeFileSync(join(ROOT, out), `${JSON.stringify({ judgedAt: new Date().toISOString(), benchCommit, ...result }, null, 2)}\n`);
    console.log(`attempt ${attempt}: ${result.previous.verdict} -> ${result.verdict}, ${out}`);
    for (const { motive, file, detail } of result.refusals) console.log(`  motive ${motive}, ${file}: ${detail}`);
  }
}
