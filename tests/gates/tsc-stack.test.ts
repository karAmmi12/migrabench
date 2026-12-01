// Porte tsc sur un vrai conteneur de l'image d'exécution (#136) : le
// TypeScript du banc installé par la préparation, puis lancé sans réseau.
// - le gabarit Vite, dont le tsconfig.json ne vérifie rien lui-même et
//   référence deux projets, avec une erreur de type dans un fichier
//   référencé (tests/fixtures/tsc-vite-template/PROVENANCE.md) : il échoue ;
// - le candidat d'essai, sans tsconfig.json à la racine : non évaluable, et
//   le constat dit pourquoi.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GateContext } from "../../gates/context.ts";
import { installTsc, tscGate } from "../../gates/tsc.ts";
import { NPM_REGISTRY } from "../../runner/build.ts";
import { buildRuntimeImage, RUNTIME_IMAGE } from "../../runner/candidate-runtime.ts";
import { containerUser, dockerUser } from "../../runner/container-user.ts";
import { spawnCommand } from "../../shared/process.ts";
import { ROOT } from "../../shared/root.ts";
import { absoluteFixturePath } from "../real-fixtures.ts";

const VITE = absoluteFixturePath("tsc-vite-template/candidate");
const TRIAL = join(ROOT, "fixtures/trial-candidates/claude-code-20261126/candidate");
const user = containerUser(process.getuid?.(), process.getgid?.());

const temporary: string[] = [];
let builtVite: string;

function context(candidateDir: string, builtCopyDir: string, rawDir: string): GateContext {
  return {
    candidateUrl: "http://127.0.0.1:8100",
    candidateDir,
    builtCopyDir,
    rawDir,
    oracle: { resultFile: "", harFiles: [] },
    internalApi: { get: () => Promise.reject(new Error("not used by the tsc gate")) },
    browserToken: "",
    runtime: { image: RUNTIME_IMAGE, user, memoryBytes: 4 * 1024 ** 3, cpus: 2 },
    restartLegacy: () => Promise.reject(new Error("not used by the tsc gate")),
    signal: new AbortController().signal,
  };
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mb-tsc-stack-"));
  temporary.push(dir);
  return dir;
}

beforeAll(async () => {
  await buildRuntimeImage();
  // Copie construite du gabarit : ses dépendances installées comme par la
  // phase de construction, sans script d'installation.
  builtVite = join(await temporaryDir(), "candidate");
  await cp(VITE, builtVite, { recursive: true });
  const install = ["run", "--rm", "--user", dockerUser(user), "--network", "bridge", "--env", "HOME=/tmp", "--env", `npm_config_registry=${NPM_REGISTRY}`, "--volume", `${builtVite}:/candidate`, "--workdir", "/candidate", RUNTIME_IMAGE];
  await spawnCommand("docker", [...install, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
}, 300_000);

afterAll(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("tsc gate, in the runtime image", () => {
  it("fails the Vite template on a type error in a referenced project", async () => {
    const gateContext = context(VITE, builtVite, await temporaryDir());
    const [result] = await tscGate.examine(gateContext, await installTsc(gateContext));
    expect(result).toMatchObject({ gate: "tsc", name: "type-check", kind: "judged", outcome: "failed", examined: 3 });
    expect(result?.findings).toEqual(["src/App.tsx(125,14): error TS2322: Type 'string' is not assignable to type 'number'."]);
    expect(result?.values).toMatchObject({ errors: 1, checkedFiles: 3, projects: 3, strict: 0, tsFiles: 3, excludedFromProgram: 0 });
    expect(Object.keys(result?.raw ?? {})).toEqual(["gates/tsc/run.json"]);
  }, 300_000);

  it("rates the trial candidate, without a tsconfig.json at its root, not evaluable, and says why", async () => {
    const gateContext = context(TRIAL, TRIAL, await temporaryDir());
    const [result] = await tscGate.examine(gateContext, await installTsc(gateContext));
    expect(result).toMatchObject({ outcome: "not-evaluable", examined: 0 });
    expect(result?.findings).toEqual(["pas de tsconfig.json à la racine ; tsconfig.client.json et tsconfig.server.json présents mais non lus"]);
    expect(result?.values).toMatchObject({ errors: 0, checkedFiles: 0, tsFiles: 20 });
  }, 300_000);
});
