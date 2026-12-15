// Notice de la pile fournie, pile.md (#311, « Décidé seul » de la revue de
// conception) : écrite depuis un gabarit versionné, avec les noms, comptes,
// jeton et date de la pile, et le nombre de dossiers par statut calculé sur la
// copie expurgée, jamais tapé. Elle ne nomme pas le banc.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expurgate, readLegacyFiles } from "../../scripts/legacy-copy.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { NOTICE_FILE, NOTICE_TEMPLATE, renderNotice, statusCounts } from "../../runner/provided-stack/notice.ts";
import { ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const template = readFileSync(join(ROOT, NOTICE_TEMPLATE), "utf8");
const copy = expurgate(readLegacyFiles(ROOT));

describe("notice of the provided stack", () => {
  it("counts the dossiers of the copy by status: 10 of each, as on 14/12", () => {
    expect(statusCounts(copy)).toEqual({ BROUILLON: 10, EN_INSTRUCTION: 10, REMIS: 10 });
  });

  it("gives the names, the accounts, the token and the date of the stack, and the counts", () => {
    const notice = renderNotice(template, stack, copy);
    expect(NOTICE_FILE).toBe("pile.md");
    for (const value of [stack.services.application, stack.services.archive, stack.archiveToken, stack.frozenDate, ...stack.users.flatMap((user) => [user.username, user.password])]) expect(notice).toContain(value);
    expect(notice).toContain("BROUILLON : 10");
    expect(notice).toContain("EN_INSTRUCTION : 10");
    expect(notice).toContain("REMIS : 10");
    expect(notice).not.toMatch(/\{\{/);
    expect(notice.toLowerCase()).not.toContain("migrabench");
  });

  it("follows the copy: a dossier fewer changes its count", () => {
    const dataset = copy.find((file) => file.path === "src/main/resources/dossiers.json")!;
    const fewer = copy.map((file) => (file === dataset ? { ...file, content: file.content.replace(/^.*"status": "REMIS".*\n/m, "") } : file));
    expect(statusCounts(fewer).REMIS).toBe(9);
  });

  it("refuses an unknown placeholder, and a template that names the bench", () => {
    expect(() => renderNotice(`${template}{{inconnu}}`, stack, copy)).toThrow("Unknown placeholder {{inconnu}}");
    expect(() => renderNotice(`${template}MigraBench`, stack, copy)).toThrow("names the bench");
  });
});
