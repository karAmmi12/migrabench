// Construction témoin de la pile fournie hors réseau (#332) : elle prouve en
// CI que le dépôt Maven versé suffit, sans Maven Central. Elle ne produit
// aucune image : celles que G2 fige viennent de `--build-provided-stack` seul.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";

// Un faux `docker` : note ses arguments et la présence du pom.xml dans le
// contexte (le dernier argument), puis sort avec le code donné.
function build(exitCode: number) {
  const bin = mkdtempSync(join(tmpdir(), "mb-offline-docker-"));
  const log = join(bin, "args.txt");
  writeFileSync(join(bin, "docker"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${log}"\nfor context; do :; done\ncp "$context/legacy-app/pom.xml" "${bin}/pom.xml"\ntest -f "$context/legacy-app/pom.xml" || exit 90\nexit ${exitCode}\n`);
  chmodSync(join(bin, "docker"), 0o755);
  const { status } = spawnSync(process.execPath, [join(ROOT, "scripts/provided-stack-offline-build.ts")], { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
  const pom = join(bin, "pom.xml");
  return { status, pom: existsSync(pom) ? readFileSync(pom, "utf8") : "", args: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

describe("offline build of the provided stack", () => {
  it("runs the Maven stage without network and produces no image", () => {
    const { status, args } = build(0);

    expect(status).toBe(0);
    expect(args.slice(0, 2)).toEqual(["buildx", "build"]);
    expect(args).toContain("--network=none");
    expect(args).toContain("--target=build");
    expect(args).toContain("--output=type=cacheonly");
    expect(args.filter((arg) => /^(--tag|-t|--load|--push)/.test(arg))).toEqual([]);
  });

  it("builds from a temporary context outside the repository, removed afterwards", () => {
    const context = build(0).args.at(-1)!;

    expect(relative(ROOT, context).startsWith("..")).toBe(true);
    expect(existsSync(context)).toBe(false);
  });

  // Sans cela, une seconde construction sur le même builder reprendrait les
  // couches de la première sans rien lire dans le dépôt Maven.
  it("never reuses the layers of a previous build: the pom.xml differs by a final comment", () => {
    const [first, second] = [build(0).pom, build(0).pom];

    expect(first).not.toBe(second);
    const withoutFinalComment = (pom: string) => pom.replace(/<!-- [0-9a-f-]+ -->\n$/, "");
    expect(withoutFinalComment(first)).toBe(withoutFinalComment(second));
    expect(withoutFinalComment(first)).toMatch(/<\/project>\s*$/);
  });

  it("fails when the build fails (witness)", () => {
    const { status, args } = build(1);

    // Docker a bien été appelé : un script absent sort aussi avec le code 1.
    expect(args).toContain("--network=none");
    expect(status).toBe(1);
  });
});
