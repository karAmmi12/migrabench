// Ordre de test des 25 lancements (#317, revue de conception, point A3).
// L'ordre réel n'existe qu'au second gel, dans prompts/framing/campaign.json ;
// celui-ci suit le tableau de la spec 07 (« Mesure », point 3).
// `testOrderRepository` construit un dépôt jetable, avec son propre `origin`,
// où le lanceur tourne sans modification : le kit de test y est au chemin
// réel, les deux configurations cadrées sont factices, et chaque candidat est
// un dossier d'un seul fichier (le lanceur n'en lit que l'existence). Rien de
// factice n'entre dans ce dépôt-ci.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PhaseDEntry } from "../../score/kit-campaign.ts";
import { ROOT } from "../../shared/root.ts";

export const FOUR_CONFIGURATIONS = [
  { id: "claude-code-without-framing", framing: "without-framing" },
  { id: "antigravity-cli-without-framing", framing: "without-framing" },
  { id: "claude-code-with-framing", framing: "with-framing" },
  { id: "antigravity-cli-with-framing", framing: "with-framing" },
] as const;

// Le tableau de la spec 07 : R, une référence ; A à D, les configurations
// ci-dessus dans l'ordre ; le chiffre, le rang.
const TABLE = "R1 A1 B1 C1 D1 B2 R2 C2 D2 A2 C3 D3 R3 A3 B3 D4 A4 B4 R4 C4 A5 B5 C5 D5 R5";
export const TEST_ORDER: PhaseDEntry[] = TABLE.split(" ").map((cell) => {
  const rank = Number(cell[1]);
  return cell[0] === "R" ? { reference: rank } : { configuration: FOUR_CONFIGURATIONS["ABCD".indexOf(cell[0]!)]!.id, rank };
});

export const testKit = (phaseD: PhaseDEntry[] = TEST_ORDER, n = 5) => ({
  format: "kit-campaign/2",
  ceilingMs: 3_600_000,
  n,
  dockerVm: { memoryBytes: 8_216_887_296, ncpu: 14, desktop: "Docker Desktop 4.55.0 (213807)" },
  phaseD,
});

// `kit` nul : un dépôt sans kit de cadrage, comme avant le second gel.
export function testOrderRepository(kit: unknown = testKit()): { root: string; benchCommit: string } {
  const dir = mkdtempSync(join(tmpdir(), "launch-order-"));
  const root = join(dir, "work");
  mkdirSync(root);
  // Le code de l'arbre de travail, tel quel, sans les fichiers ignorés.
  const paths = ["package.json", "scripts", "shared", "score", "runner", "gates", "oracle", "prompts", "results/configurations"];
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...paths], { cwd: ROOT, encoding: "utf8" }).split("\0");
  for (const file of files) if (file !== "" && existsSync(join(ROOT, file))) cpSync(join(ROOT, file), join(root, file), { recursive: true });
  const kitPath = join(root, "prompts/framing/campaign.json");
  if (kit === null) rmSync(kitPath, { force: true });
  else writeFileSync(kitPath, `${JSON.stringify(kit, null, 2)}\n`);
  for (const { id, framing } of FOUR_CONFIGURATIONS) {
    const runs = [1, 2, 3, 4, 5].map((rank) => `candidates/${id}/run-0${rank}`);
    if (framing === "with-framing") {
      const model = JSON.parse(readFileSync(join(ROOT, `results/configurations/${id.replace("with-framing", "without-framing")}.json`), "utf8")) as object;
      writeFileSync(join(root, `results/configurations/${id}.json`), `${JSON.stringify({ ...model, id, framing, directory: `candidates/${id}`, runs }, null, 2)}\n`);
    }
    for (const run of runs) {
      mkdirSync(join(root, run, "candidate"), { recursive: true });
      writeFileSync(join(root, run, "candidate/placeholder.txt"), "test order of #317\n");
    }
  }
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "--quiet", "--initial-branch=main");
  // Les dépendances installées, par un lien que Git ignore ici.
  symlinkSync(join(ROOT, "node_modules"), join(root, "node_modules"));
  writeFileSync(join(root, ".git/info/exclude"), "/node_modules\n");
  git("add", "--all");
  git("commit", "--quiet", "--message", "test order");
  git("init", "--quiet", "--bare", join(dir, "origin.git"));
  git("remote", "add", "origin", join(dir, "origin.git"));
  git("push", "--quiet", "origin", "main");
  return { root, benchCommit: git("rev-parse", "HEAD") };
}
