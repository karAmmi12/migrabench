// Empreinte de la branche measure de runner/cli.ts (spec 07, modification du
// 16/12 ; relecture ciblée de Gemini sur 1321027, point 2) : elle change avec
// la branche, ses options ou son import, et pas avec le reste du fichier.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { MEASURE_CLI, measureBranchParts, measureBranchVersion } from "../../scripts/measure-branch.ts";
import { G1, PINNED_VERSIONS } from "../../scripts/score-allowlist.ts";

const cli = readFileSync(join(ROOT, MEASURE_CLI), "utf8");
const pinned = measureBranchVersion(cli);
const edited = (from: string, to: string) => {
  expect(cli).toContain(from);
  return measureBranchVersion(cli.replace(from, to));
};

describe("the measure branch of runner/cli.ts", () => {
  it("is pinned at head, and reads the import, the three options and the branch", () => {
    expect(PINNED_VERSIONS[MEASURE_CLI]).toEqual([pinned]);
    expect(pinned).toMatch(/^measure-branch:[0-9a-f]{64}$/);
    const read = measureBranchParts(cli);
    expect("parts" in read && read.parts.slice(0, 4)).toEqual(['import { runMeasureCommand } from "./measure-command.ts";', 'candidate: { type: "string" }', 'counted: { type: "boolean" }', '"timeout-cap-ms": { type: "string" }']);
    expect("parts" in read && read.parts.at(-1)).toMatch(/^await runMeasureCommand\(/);
  });

  it("does not change with the rest of the file, nor with the layout of the branch", () => {
    expect(edited('build: { type: "string" } } });', 'build: { type: "string" }, "build-provided-stack": { type: "boolean" } } });')).toBe(pinned);
    expect(edited('refuse("report takes no option")', 'refuse("report takes no option at all")')).toBe(pinned);
    expect(edited("await runMeasureCommand({ candidate", "await runMeasureCommand({\n  candidate")).toBe(pinned);
  });

  it("changes with the branch, its guard, its options and its import", () => {
    expect(edited("counted: values.counted,", "counted: false,")).not.toBe(pinned);
    expect(edited('values.part !== undefined || values.assemble !== undefined) {', "values.part !== undefined) {")).not.toBe(pinned);
    expect(edited('"timeout-cap-ms": { type: "string" }', '"timeout-cap-ms": { type: "string", default: "1" }')).not.toBe(pinned);
    expect(edited('from "./measure-command.ts";', 'from "./measure-command-copy.ts";')).toBe("invalid: runMeasureCommand is not imported once from ./measure-command.ts");
  });

  it("changes when another statement takes the measure command, and is invalid when a part is missing", () => {
    // Un `if` plus haut sur "measure" devient le début de la branche : celle-ci
    // va jusqu'à la fin du fichier, et son empreinte change.
    expect(edited('if (positionals[0] === "agent-run") {', 'if (positionals[0] === "measure") process.exit(0);\nif (positionals[0] === "agent-run") {')).not.toBe(pinned);
    expect(edited('if (positionals[0] === "agent-run") {', 'const command = "measure";\nif (positionals[0] === "agent-run") {')).toMatch(/^invalid: "measure" or runMeasureCommand outside the measure branch/);
    expect(edited('if (positionals[0] === "agent-run") {', 'if (positionals[0] === "agent-run") {\n  await runMeasureCommand({ candidate: "x", counted: false, "timeout-cap-ms": undefined }, refuse);')).toMatch(/^invalid: "measure" or runMeasureCommand outside/);
    expect(edited('counted: { type: "boolean" }, ', "")).toBe("invalid: the option counted of parseArgs is not declared once");
    expect(measureBranchVersion("export {};\n")).toBe('invalid: no top-level if tests "measure"');
  });

  it("was not there at G1, when runner/cli.ts measured itself: the PR of #325 pins it", () => {
    const atG1 = execFileSync("git", ["show", `${G1}:${MEASURE_CLI}`], { cwd: ROOT, encoding: "utf8" });
    expect(measureBranchVersion(atG1)).toBe("invalid: runMeasureCommand is not imported once from ./measure-command.ts");
  });
});
