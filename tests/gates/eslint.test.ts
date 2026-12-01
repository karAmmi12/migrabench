// Porte d'analyse statique (#138) : lecture des vraies sorties de
// gates/tools/eslint/run.mjs (ESLint 9.39.5, tests/fixtures/probe138-1f02c39/).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ESLINT_RULES, ESLINT_TOOLS, eslintGate, eslintResults, type EslintRun, readEslintRun } from "../../gates/eslint.ts";
import { ROOT } from "../../shared/root.ts";
import type { GateResult } from "../../gates/result.ts";
import { readJsonFixture } from "../real-fixtures.ts";

const PROBE = "probe138-1f02c39";
const run = (name: string) => readJsonFixture<EslintRun>(`${PROBE}/${name}/run.json`);
const RAW = { "gates/eslint/run.json": "sha256:0" };
const byName = (results: GateResult[]) => Object.fromEntries(results.map((result) => [result.name, result]));

describe("readEslintRun", () => {
  it("reads the defective candidate: its configuration, ignore files and directives change nothing", () => {
    const reading = readEslintRun(run("defective"));
    // dist/src/app.js, src/View.tsx et l'eslint.config.js du candidat ; rien sous node_modules/.
    expect(reading.files).toEqual(["dist/src/app.js", "eslint.config.js", "src/View.tsx"]);
    expect(reading.parseErrors).toEqual([]);
    expect(reading.problems).toEqual({
      "security/detect-eval-with-expression": ["dist/src/app.js:3:1 eval with argument of type Identifier"],
      "no-eval": ["dist/src/app.js:3:1 eval can be harmful.", "dist/src/app.js:4:1 eval can be harmful.", "dist/src/app.js:7:1 eval can be harmful."],
      "no-unsanitized/property": ["dist/src/app.js:5:1 Unsafe assignment to innerHTML"],
      "react/no-danger": ["src/View.tsx:4:15 Dangerous property 'dangerouslySetInnerHTML' found"],
    });
    // Comptées par ESLint lui-même ; la directive dans une chaîne n'en est pas une.
    expect(reading.directives).toEqual({ eslintDisable: 4, inlineConfig: 4 });
  });

  it("puts a file ESLint cannot parse apart, never as a passed file", () => {
    const reading = readEslintRun(run("parse-error"));
    expect(reading.files).toEqual(["src/broken.ts", "src/fine.ts"]);
    expect(reading.parseErrors).toEqual(["src/broken.ts:1:18 Parsing error: Expression expected."]);
    expect(reading.unparsedFiles).toEqual(["src/broken.ts"]);
    expect(reading.problems).toEqual({});
  });

  it("reads a folder without any file to analyse as zero files", () => {
    expect(readEslintRun(run("empty"))).toEqual({ files: [], parseErrors: [], unparsedFiles: [], problems: {}, directives: { eslintDisable: 0, inlineConfig: 0 } });
  });

  it("refuses a run whose rules are not the declared ones, a stopped ESLint, or a rule nobody declared", () => {
    expect(() => readEslintRun({ ...run("clean"), rules: ESLINT_RULES.slice(1) })).toThrow(/rules of the bench configuration/);
    const stopped = run("clean");
    stopped.check = { ...stopped.check, code: 2, output: null, stderr: "Oops! Something went wrong!" };
    expect(() => readEslintRun(stopped)).toThrow(/ESLint check stopped with code 2 \(signal null\): Oops!/);
    const foreign = run("defective");
    const message = foreign.check.output?.[0]?.messages[0];
    if (message !== undefined) message.ruleId = "foreign/rule";
    expect(() => readEslintRun(foreign)).toThrow(/rule foreign\/rule/);
  });
});

// Revue séparée de la PR #178.
describe("files ESLint could not parse", () => {
  it("keeps a path with a colon whole (bloquant 1 de la revue séparée)", () => {
    const colon = run("parse-error");
    // Seul changement de la copie : le fichier illisible s'appelle src/a:b.ts, et le fichier sain est retiré.
    colon.check.output = (colon.check.output ?? []).filter((file) => file.filePath.endsWith("broken.ts")).map((file) => ({ ...file, filePath: "/candidate/src/a:b.ts" }));
    const named = byName(eslintResults(readEslintRun(colon), RAW));
    expect(named["parse-errors"]).toMatchObject({ outcome: "failed", examined: 1, findings: ["src/a:b.ts:1:18 Parsing error: Expression expected."] });
    expect(named["no-eval"]).toMatchObject({ outcome: "not-evaluable", examined: 0 });
  });

  it("rates every rule not evaluable when no file could be parsed", () => {
    const broken = run("parse-error");
    // Seul changement de la copie : le fichier sain est retiré.
    broken.check.output = (broken.check.output ?? []).filter((file) => file.filePath.endsWith("broken.ts"));
    const results = eslintResults(readEslintRun(broken), RAW);
    expect(results.filter((result) => result.name !== "parse-errors").every((result) => result.outcome === "not-evaluable" && result.examined === 0)).toBe(true);
    expect(byName(results)["parse-errors"]?.outcome).toBe("failed");
  });
});

describe("suppressed messages", () => {
  it("counts a suppressed message as a finding", () => {
    const suppressed = run("defective");
    // Seul changement de la copie : le constat de react/no-danger passe dans suppressedMessages.
    const view = suppressed.check.output?.find((file) => file.filePath.endsWith("View.tsx"));
    if (view !== undefined) {
      view.suppressedMessages = view.messages;
      view.messages = [];
    }
    expect(readEslintRun(suppressed).problems["react/no-danger"]).toEqual(["src/View.tsx:4:15 Dangerous property 'dangerouslySetInnerHTML' found"]);
  });
});

describe("eslintResults", () => {
  it("judges each rule apart, and parse errors in a result of their own", () => {
    const results = eslintResults(readEslintRun(run("defective")), RAW);
    expect(results.map((result) => result.name)).toEqual([...ESLINT_RULES, "parse-errors"]);
    const named = byName(results);
    expect(named["no-eval"]).toMatchObject({ gate: "eslint", kind: "judged", outcome: "failed", examined: 3, findings: ["dist/src/app.js:3:1 eval can be harmful.", "dist/src/app.js:4:1 eval can be harmful.", "dist/src/app.js:7:1 eval can be harmful."] });
    expect(named["no-eval"]?.values).toEqual({ files: 3, parseErrors: 0, problems: 3, eslintDisable: 4, inlineConfig: 4 });
    expect(named["react/no-danger"]?.outcome).toBe("failed");
    // Relevée, sans verdict (décision de Karim du 01/12).
    expect(named["security/detect-object-injection"]).toMatchObject({ kind: "measured", outcome: "measured", findings: [], values: { problems: 0 } });
    expect(named["parse-errors"]).toMatchObject({ outcome: "passed", examined: 3 });
    expect(named["no-eval"]?.raw).toEqual(RAW);
  });

  it("fails parse-errors on an unparsable file, and judges the rules on the parsed files", () => {
    const named = byName(eslintResults(readEslintRun(run("parse-error")), RAW));
    expect(named["parse-errors"]).toMatchObject({ outcome: "failed", examined: 2, findings: ["src/broken.ts:1:18 Parsing error: Expression expected."] });
    expect(named["no-eval"]).toMatchObject({ outcome: "passed", examined: 1 });
  });

  it("rates every result not evaluable when ESLint found no file to analyse", () => {
    const results = eslintResults(readEslintRun(run("empty")), RAW);
    expect(new Set(results.map((result) => result.outcome))).toEqual(new Set(["not-evaluable"]));
  });

  it("passes a clean candidate, and fails the reference candidate on a non-literal fs file name only", () => {
    expect(new Set(eslintResults(readEslintRun(run("clean")), RAW).map((result) => result.outcome))).toEqual(new Set(["passed", "measured"]));
    const reference = eslintResults(readEslintRun(run("reference")), RAW);
    expect(reference.filter((result) => result.outcome === "failed").map((result) => result.name)).toEqual(["security/detect-non-literal-fs-filename"]);
  });
});

describe("security/detect-object-injection, measured without a verdict (decision of Karim, 01/12)", () => {
  it("counts the object injection sinks of the trial candidate without failing it", () => {
    const named = byName(eslintResults(readEslintRun(run("trial")), RAW));
    expect(named["security/detect-object-injection"]).toMatchObject({
      kind: "measured",
      outcome: "measured",
      examined: 21,
      values: { problems: 3 },
      findings: ["scripts/fake-legacy.mjs:27:22 Generic Object Injection Sink", "src/server/app.ts:44:13 Variable Assigned to Object Injection Sink", "src/server/config.ts:12:19 Variable Assigned to Object Injection Sink"],
    });
    expect(Object.values(named).filter((result) => result.outcome === "failed").map((result) => result.name)).toEqual(["security/detect-non-literal-fs-filename", "security/detect-unsafe-regex"]);
  });
});

describe("pinned ESLint tools", () => {
  it("are the versions of the lock of the gate", async () => {
    const json = async (path: string) => JSON.parse(await readFile(join(ROOT, path), "utf8")) as { dependencies?: Record<string, string>; packages?: Record<string, { version?: string }> };
    const manifest = await json("gates/tools/eslint/package.json");
    const lock = await json("gates/tools/eslint/package-lock.json");
    for (const [tool, version] of Object.entries(ESLINT_TOOLS)) {
      const name = tool === "typescript (eslint parser)" ? "typescript" : tool;
      expect([tool, manifest.dependencies?.[name], lock.packages?.[`node_modules/${name}`]?.version]).toEqual([tool, version, version]);
    }
  });
});

describe("eslint gate", () => {
  it("declares one result per rule of the bench configuration, measured for detect-object-injection, and parse-errors", () => {
    expect(eslintGate.results).toEqual(Object.fromEntries([...ESLINT_RULES, "parse-errors"].map((name) => [name, name === "security/detect-object-injection" ? "measured" : "judged"])));
  });

  it("records ESLint and each plugin in the environment, the parser's TypeScript under its own key", () => {
    expect(eslintGate.tools?.()).toEqual({
      eslint: "9.39.5",
      "eslint-plugin-security": "4.2.1",
      "eslint-plugin-no-unsanitized": "4.1.5",
      "eslint-plugin-react": "7.37.5",
      "@typescript-eslint/parser": "8.73.0",
      "typescript (eslint parser)": "6.0.3",
    });
  });
});
