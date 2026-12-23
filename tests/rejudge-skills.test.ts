// Le rejugement des tentatives (#313, cas 3), sur une copie de la vraie
// tentative 1.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { rejudge, REJUDGEMENT_FILE } from "../scripts/rejudge-skills.ts";
import { ATTEMPTS, CONTROL_FILES } from "../scripts/write-skills.ts";
import { cited, sha256 } from "../shared/digest.ts";

const SKILL = "work/skills/inventaire-struts/SKILL.md";
const RECORD = "record.json";
const clean: string[] = [];
afterEach(() => {
  for (const dir of clean.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function copy(): { root: string; at: (file: string) => string } {
  const root = mkdtempSync(join(tmpdir(), "mb-rejudge-"));
  clean.push(root);
  for (const path of [`${ATTEMPTS}/1`, ...CONTROL_FILES]) cpSync(path, join(root, path), { recursive: true });
  return { root, at: (file) => join(root, ATTEMPTS, "1", file) };
}

it("refuses an attempt that the old control let through, a missing tool in a block without a language", () => {
  const { root, at } = copy();
  const text = `${readFileSync(at(SKILL), "utf8")}\n\`\`\`\nmvn package\n\`\`\`\n`;
  writeFileSync(at(SKILL), text);
  const record = JSON.parse(readFileSync(at(RECORD), "utf8"));
  record.digests[SKILL] = cited(sha256(text));
  writeFileSync(at(RECORD), JSON.stringify(record));
  expect(rejudge(root, "1")).toMatchObject({ verdict: "refused", refusals: [{ motive: 3 }], previous: { verdict: "admissible" } });
});

it("refuses to judge a skill that is not the one of the record", () => {
  const { root, at } = copy();
  writeFileSync(at(SKILL), "autre\n");
  expect(() => rejudge(root, "1")).toThrow("is not the one of its record");
});

it("leaves the verdict of a session that was not evaluable", () => {
  const { root, at } = copy();
  writeFileSync(at(RECORD), JSON.stringify({ ...JSON.parse(readFileSync(at(RECORD), "utf8")), verdict: "not-evaluable" }));
  expect(rejudge(root, "1")).toMatchObject({ verdict: "not-evaluable", refusals: [] });
});

// Sans objet tant qu'aucune tentative n'est rejugée.
it("each versioned rejudgement is the one that the control of the repository gives", () => {
  for (const attempt of readdirSync(ATTEMPTS)) {
    const path = join(ATTEMPTS, attempt, REJUDGEMENT_FILE);
    if (existsSync(path)) expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject(rejudge(".", attempt));
  }
});
