// Dépôt Maven de la pile fournie dans le job des deux piles (#332) : un cache
// à elle, jamais celui de la mesure (#311, revue de conception, cas 6), versé
// avant la construction et prouvé hors réseau avant qu'elle ne puisse
// télécharger ce qui manquerait.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../.github/workflows/provided-stack.yml", import.meta.url), "utf8");
const steps = workflow.split(/\n(?= {6}- )/).slice(1);

function step(name: string): string {
  const found = steps.filter((text) => text.includes(`name: ${name}\n`));
  if (found.length !== 1) throw new Error(`${found.length} steps ${name} in provided-stack.yml`);
  return found[0]!;
}
const position = (name: string) => steps.indexOf(step(name));

const RESTORE = "Restauration du dépôt Maven de la pile fournie";
const IMPORT = "Versement du dépôt Maven de la pile fournie";
const OFFLINE = "Construction témoin de la pile fournie, hors réseau";
const BUILD = "Construction de la pile fournie";
const EXPORT = "Extraction du dépôt Maven de la pile fournie";
const SAVE = "Sauvegarde du dépôt Maven de la pile fournie";
const HIT = "if: steps.provided-stack-maven.outputs.cache-hit == 'true'\n";
const MISS = "if: steps.provided-stack-maven.outputs.cache-hit != 'true'\n";

describe("two-stacks job, Maven repository of the provided stack", () => {
  it("restores, imports and proves the repository offline before the build, and saves it after", () => {
    const order = [RESTORE, IMPORT, OFFLINE, BUILD, EXPORT, SAVE].map(position);

    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it("keys the cache apart from the one of the measure, on the pom and the Dockerfile of the stack", () => {
    const key = /\n {10}key: (.*)/.exec(step(RESTORE))![1]!;

    expect(key).toBe("provided-stack-maven-${{ runner.os }}-${{ hashFiles('fixtures/legacy-app/pom.xml', 'runner/provided-stack/files/application.Dockerfile') }}");
    // Une clé de repli rendrait un dépôt d'un autre pom.xml.
    expect(step(RESTORE)).not.toContain("restore-keys");
    expect(step(SAVE)).toContain("key: ${{ steps.provided-stack-maven.outputs.cache-primary-key }}\n");
  });

  it("imports and proves only a restored repository, exports and saves only a missing one", () => {
    for (const name of [IMPORT, OFFLINE]) expect(step(name)).toContain(HIT);
    expect(step(EXPORT)).toContain(MISS);
    // Une clé ne se réécrit pas : un dossier vide, laissé par une extraction en
    // échec, resterait sous elle et ferait échouer chaque construction témoin.
    expect(step(EXPORT)).toContain("id: provided-stack-maven-export\n");
    expect(step(SAVE)).toContain("if: steps.provided-stack-maven-export.outcome == 'success'\n");
  });

  it("reads and writes the cache of the provided stack, in a folder of its own", () => {
    const folder = "$RUNNER_TEMP/provided-stack-maven";

    expect(step(IMPORT)).toContain(`run: scripts/maven-cache.sh import "${folder}" provided-stack\n`);
    expect(step(EXPORT)).toContain(`run: scripts/maven-cache.sh export "${folder}" provided-stack\n`);
    for (const name of [RESTORE, SAVE]) expect(step(name)).toContain("path: ${{ runner.temp }}/provided-stack-maven\n");
  });

  it("never turns the job red for an incident while saving the cache", () => {
    for (const name of [EXPORT, SAVE]) expect(step(name)).toContain("continue-on-error: true\n");
  });

  // Un cache sauvé par une PR n'est lisible que d'elle ; celui de main l'est
  // de toutes.
  it("runs on main, so that every pull request finds the cache", () => {
    expect(workflow).toMatch(/\n {2}push:\n {4}branches: \[main\]\n/);
    const [pullRequest, push] = [...workflow.matchAll(/\n {4}paths:\n((?: {6}- .*\n)+)/g)].map((match) => match[1]);
    expect(pullRequest).toContain("provided-stack-offline-build.ts");
    expect(push).toBe(pullRequest);
  });
});
