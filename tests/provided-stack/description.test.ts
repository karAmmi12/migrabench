// Description de la pile fournie (#311, spec 07, « La pile fournie ») : ses
// valeurs propres, différentes de celles de la mesure. Le test lit les
// valeurs de la mesure pour comparer ; le code de la pile ne les lit jamais.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { parseUsers } from "../../scripts/users.ts";
import { readBenchEnv, ROOT } from "../../shared/root.ts";

const text = () => readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8");
const changed = (change: (json: Record<string, any>) => void) => {
  const json = JSON.parse(text());
  change(json);
  return JSON.stringify(json);
};

describe("description of the provided stack", () => {
  it("reads the versioned description", () => {
    const stack = parseProvidedStack(text());
    expect(stack.services).toEqual({ application: "application", archive: "archivage" });
    expect(stack.users.map((user) => user.role).sort()).toEqual(["agent", "instructeur"]);
  });

  it("differs from the measure on every value", async () => {
    const stack = parseProvidedStack(text());
    const env = await readBenchEnv();
    const measureUsers = parseUsers(readFileSync(join(ROOT, "fixtures/users.json"), "utf8"));
    expect(stack.frozenDate).not.toBe(env["FROZEN_DATE"]);
    expect(stack.archiveToken).not.toBe(env["ARCHIVE_TOKEN"]);
    for (const user of stack.users) {
      for (const measure of measureUsers) {
        expect(user.username).not.toBe(measure.username);
        expect(user.password).not.toBe(measure.password);
      }
    }
  });

  it("refuses a description of another format", () => {
    expect(() => parseProvidedStack(changed((json) => (json.format = "provided-stack/0")))).toThrow(/format/);
  });

  it("refuses a frozen date that is not a day", () => {
    expect(() => parseProvidedStack(changed((json) => (json.frozenDate = "2025-02-30")))).toThrow(/frozenDate/);
  });

  it("refuses an unknown field", () => {
    expect(() => parseProvidedStack(changed((json) => (json.envFile = ".env")))).toThrow(/envFile/);
  });

  it("refuses users without both roles", () => {
    expect(() => parseProvidedStack(changed((json) => json.users.pop()))).toThrow(/instructeur/);
  });

  it("refuses a service name the measure stack uses", () => {
    expect(() => parseProvidedStack(changed((json) => (json.services.application = "legacy")))).toThrow(/legacy/);
  });
  it.each([
    ["missing", (json: Record<string, any>) => delete json.limits],
    ["without the archive", (json: Record<string, any>) => delete json.limits.archive],
    ["with a memory of zero", (json: Record<string, any>) => (json.limits.application.memoryBytes = 0)],
    ["with a fractional memory", (json: Record<string, any>) => (json.limits.archive.memoryBytes = 1.5)],
    ["without processors", (json: Record<string, any>) => (json.limits.archive.cpus = 0)],
    ["with an unknown field", (json: Record<string, any>) => (json.limits.application.swap = 1)],
  ])("refuses limits %s", (_, change) => {
    expect(() => parseProvidedStack(changed(change))).toThrow(/limits/);
  });
});
