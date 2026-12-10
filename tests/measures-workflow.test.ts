// Entrée `candidate` du workflow « Mesures » (#293) : jamais interpolée dans
// un shell. `${{ inputs.candidate }}` n'apparaît que comme valeur d'une
// variable d'environnement ; la valeur est validée avant toute mesure, par le
// job `changes` dont dépendent tous les groupes.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = new URL("../.github/workflows/", import.meta.url);
const workflow = readFileSync(new URL("measures.yml", dir), "utf8");

// Bloc YAML d'un job : de `  <id>:` jusqu'au job suivant.
function job(id: string): string {
  const start = workflow.indexOf(`\n  ${id}:\n`);
  if (start === -1) throw new Error(`No job ${id} in measures.yml`);
  const rest = workflow.slice(start + 1).split("\n").slice(1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return rest.slice(0, end === -1 ? undefined : end).join("\n");
}

// Une étape d'un job, de son `- ` à la suivante.
function step(jobId: string, name: string): string {
  const steps = job(jobId).split(/\n(?= {6}- )/);
  const found = steps.find((text) => text.includes(`name: ${name}\n`));
  if (found === undefined) throw new Error(`No step ${name} in job ${jobId}`);
  return found;
}

describe("measures workflow, candidate input", () => {
  it("declares an optional candidate input, empty by default", () => {
    expect(workflow).toMatch(/\n {2}workflow_dispatch:\n {4}inputs:\n {6}candidate:\n(?: {8}.*\n)+/);
    const input = /\n {6}candidate:\n((?: {8}.*\n)+)/.exec(workflow)![1]!;
    expect(input).toContain("required: false");
    expect(input).toContain('default: ""');
    expect(input).toContain("type: string");
  });

  it.each(readdirSync(dir).filter((file) => /\.ya?ml$/.test(file)))("%s reads inputs only as the value of an environment variable", (file) => {
    const lines = readFileSync(new URL(file, dir), "utf8").split("\n");
    for (const line of lines.filter((text) => text.includes("inputs."))) {
      expect(line).toMatch(/^ +MB_CANDIDATE: \$\{\{ inputs\.candidate \}\}$/);
    }
  });

  it("validates the value in the changes job, before any measure group starts", () => {
    const check = step("changes", "Candidat demandé");
    expect(check).toContain("MB_CANDIDATE: ${{ inputs.candidate }}");
    expect(check).toContain("run: node scripts/check-candidate-input.ts\n");
    expect(job("measure-group")).toContain("needs: changes");
  });

  it("measures the requested candidate in the counted case of the reference group, the command line unchanged", () => {
    const measure = step("measure-group", "Candidat de référence, ou candidat demandé");
    expect(measure).toContain("MB_CANDIDATE: ${{ inputs.candidate }}");
    expect(measure).toContain('run: exec node scripts/run-measure-case.ts "$REFERENCE_CASE"');
    expect(measure).toContain("if: matrix.group == 'reference'");
  });

  // Mêmes jobs à chaque lancement : la matrice ne dépend pas de l'entrée.
  it("runs the same six groups whatever the input", () => {
    const header = job("measure-group").split("\n    steps:\n")[0]!;
    expect(header).not.toContain("inputs");
    expect(job("measures")).not.toContain("inputs");
    expect([...job("measure-group").matchAll(/^ {10}- group: (\S+)$/gm)].map((match) => match[1])).toEqual(["reference", "defective", "xss", "role", "auth", "har"]);
  });

  it("keeps the minimal permissions", () => {
    expect(workflow).toMatch(/\npermissions:\n {2}contents: read\n\n/);
    expect(job("changes")).toContain("permissions:\n      contents: read\n      actions: read\n");
    expect(job("measure-group")).not.toContain("permissions:");
  });
});
