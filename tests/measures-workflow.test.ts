// Entrée `candidate` du workflow « Mesures » (#293) : jamais interpolée dans
// un shell. `${{ inputs.candidate }}` n'apparaît que comme valeur d'une
// variable d'environnement ; la valeur est validée avant toute mesure, par le
// job `changes` dont dépendent tous les groupes.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GATES_PHASE_TIMEOUT_MS } from "../gates/registry.ts";
import { relayGate } from "../gates/relay.ts";
import { SCENARIOS } from "../oracle/proof.ts";
import { SAFETY_CAP } from "../runner/limits.ts";
import { DOCKER_TIMEOUTS } from "../shared/docker-timeouts.ts";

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

// Le délai du job du groupe `reference`, qui mesure le candidat d'un run
// (#293, revue de Gemini, point 0) : il doit tomber après tous les délais
// internes d'une mesure dont l'expiration donne un verdict au candidat. Sinon,
// un candidat lent est coupé par SIGINT, et son échec devient `invalid`
// (`interrupted`). Les délais du démon Docker n'y entrent pas : leur
// expiration rend déjà la mesure invalide (`docker-unresponsive`).
describe("measures workflow, timeout of the reference group", () => {
  const MINUTE = 60_000;
  // Partie du job hors de la mesure du candidat : installation, pile, verrou
  // du banc, mesure interrompue et porte du relais. Plus long écart relevé
  // entre la durée du job `measures / reference` et celle de son étape de
  // mesure, sur 266 jobs de « Mesures » lus le 10/12 : 403 s (exécution
  // 46997382438, job 658 s, étape 255 s).
  const OUTSIDE_THE_MEASURE_MS = 403_000;
  // Délai de Playwright par scénario, l'oracle n'en fixant aucun : 30 s pour
  // le test, et autant pour le démontage de ses fixtures et ses afterEach
  // (documentation de Playwright, « Timeouts », lue le 10/12). Scénarios en
  // série, au pire.
  const PLAYWRIGHT_TEST_TIMEOUT_MS = 30_000;
  const MARGIN_MS = 5 * MINUTE;

  // Les délais de la construction et du démarrage : le plafond de sécurité,
  // ou un étalonnage versionné s'il en donne de plus longs.
  const calibrations = readdirSync(new URL("../results/calibration/", import.meta.url))
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(new URL(`../results/calibration/${file}`, import.meta.url), "utf8")) as { limits: { buildTimeoutMs: number; readyTimeoutMs: number } });
  const buildMs = Math.max(SAFETY_CAP.buildTimeoutMs, ...calibrations.map(({ limits }) => limits.buildTimeoutMs));
  const readyMs = Math.max(SAFETY_CAP.readyTimeoutMs, ...calibrations.map(({ limits }) => limits.readyTimeoutMs));

  it("lets the oracle keep the default timeout of Playwright", () => {
    expect(readFileSync(new URL("../oracle/playwright.config.ts", import.meta.url), "utf8")).not.toMatch(/\btimeout:|globalTimeout/);
    const oracle = new URL("../oracle/", import.meta.url);
    const files = [...readdirSync(oracle).filter((file) => file.endsWith(".ts")), ...readdirSync(new URL("scenarios/", oracle)).map((file) => `scenarios/${file}`)];
    for (const file of files) expect(readFileSync(new URL(file, oracle), "utf8"), file).not.toMatch(/\.setTimeout\(|\.slow\(/);
  });

  it("falls after every internal timeout of the measure, with a margin", () => {
    // La porte du relais se joue dans la clôture, hors de
    // GATES_PHASE_TIMEOUT_MS, et `usage.end` lance un `docker inspect` borné
    // par DOCKER_TIMEOUTS.command (#297, point 4).
    const closing = relayGate.timeoutMs + DOCKER_TIMEOUTS.command;
    const measure = buildMs + readyMs + SCENARIOS * 2 * PLAYWRIGHT_TEST_TIMEOUT_MS + GATES_PHASE_TIMEOUT_MS + DOCKER_TIMEOUTS.logs + closing;
    const timeout = /\n {10}- group: reference\n(?: {12}#.*\n)* {12}timeout: (\d+)\n/.exec(workflow)?.[1];
    expect(timeout).toBeDefined();
    expect(Number(timeout) * MINUTE).toBeGreaterThanOrEqual(OUTSIDE_THE_MEASURE_MS + measure + MARGIN_MS);
  });
});
