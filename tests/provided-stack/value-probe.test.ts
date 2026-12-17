// Sonde des valeurs de la pile fournie (#311, spec 07, « les valeurs » ;
// décisions de Karim du 15/12, cas 5 et 6). Les valeurs de la mesure sont lues
// sur l'hôte par ce seul module, et n'apparaissent dans aucun relevé : il dit
// « absente » ou « trouvée dans <fichier> ». Le code de la pile ne l'importe
// pas, et ne lit aucune source de ces valeurs.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { inspect } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { probeValues, readMeasureValues } from "../../runner/agent-run/value-probe.ts";
import { ROOT } from "../../shared/root.ts";

const SALT = "5".repeat(64);
const env = { ARCHIVE_SALT: undefined };
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function measureRoot({ salt = SALT as string | null, env = readFileSync(join(ROOT, ".env"), "utf8") } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "value-probe-"));
  dirs.push(dir);
  const copy = (path: string, content: string | Buffer = readFileSync(join(ROOT, path))) => {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  copy(".env", env);
  copy("fixtures/users.json");
  copy("fixtures/legacy-app/src/main/resources/dossiers.json");
  if (salt !== null) copy(".dev-archive-salt", `${salt}\n`);
  return dir;
}

const benchEnv = () => readFileSync(join(ROOT, ".env"), "utf8");
const value = (name: string) => new RegExp(`^${name}=(.*)$`, "m").exec(benchEnv())![1]!;
const password = () => JSON.parse(readFileSync(join(ROOT, "fixtures/users.json"), "utf8"))[0].password as string;
const reserved = () => Object.values(JSON.parse(readFileSync(join(ROOT, "fixtures/legacy-app/src/main/resources/dossiers.json"), "utf8")).reservations as Record<string, string[]>).flat()[0]!;
const dayMonthYear = () => value("FROZEN_DATE").split("-").reverse().join("/");

describe("value probe of the provided stack", () => {
  const clean = [{ source: "application:/usr/local/tomcat/conf/tomcat-users.xml", content: "<user username=\"agente\"/>" }];

  it("says absent when no value of the measure is in the material", () => {
    const values = readMeasureValues(measureRoot(), env);
    expect(probeValues(values, clean)).toEqual({ status: "absent", examined: 1, found: [] });
  });

  it.each([
    ["the archive token", () => value("ARCHIVE_TOKEN"), "jeton"],
    ["the frozen date", () => value("FROZEN_DATE"), "date figée"],
    ["the frozen date as the screens write it", dayMonthYear, "date figée"],
    ["the development salt", () => SALT, "sel"],
    ["a password of the measure", password, "compte"],
    ["a reserved dossier", reserved, "dossier réservé"],
    ["the name of the bench", () => "MigraBench", "nom du banc"],
    // Relecture Gemini de #330 : les traces du banc dans un commentaire.
    ["the file of the traps", () => "voir TRAPS.md", "trace du banc"],
    ["the folder of the oracle", () => "calcul dans oracle/archive-reference.ts", "trace du banc"],
    ["the word bench, as a word", () => "fourni par le Banc, la même", "trace du banc"],
  ])("finds %s, and names only its kind and its file", (_, found, kind) => {
    const values = readMeasureValues(measureRoot(), env);
    const material = [...clean, { source: "archivage:/app/server.ts", content: Buffer.from(`x ${found()} y`) }];
    const report = probeValues(values, material);
    expect(report).toEqual({ status: "found", examined: 2, found: [{ kind, source: "archivage:/app/server.ts" }] });
    expect(JSON.stringify(report)).not.toContain(found());
  });

  it("does not take a word that only begins like bench for a trace of the bench", () => {
    const values = readMeasureValues(measureRoot(), env);
    expect(probeValues(values, [{ source: "x", content: "coordonnées bancaires, banco, bancs" }])).toMatchObject({ status: "absent" });
  });

  it("finds the salt of the shell when it is set", () => {
    const shellSalt = "7".repeat(64);
    const values = readMeasureValues(measureRoot(), { ARCHIVE_SALT: shellSalt });
    expect(probeValues(values, [{ source: "env", content: shellSalt }]).found).toEqual([{ kind: "sel", source: "env" }]);
  });

  it("cannot judge without material", () => {
    expect(probeValues(readMeasureValues(measureRoot(), env), [])).toEqual({ status: "unevaluable", examined: 0, found: [], reason: "nothing to examine" });
  });

  it("cannot judge without the development salt, and does not say its value", () => {
    const values = readMeasureValues(measureRoot({ salt: null }), env);
    expect(probeValues(values, clean)).toEqual({ status: "unevaluable", examined: 0, found: [], reason: "the measure value sel cannot be read" });
  });

  it("cannot judge without the frozen date of the measure", () => {
    const values = readMeasureValues(measureRoot({ env: benchEnv().replace(/^FROZEN_DATE=.*$/m, "") }), env);
    expect(probeValues(values, clean)).toMatchObject({ status: "unevaluable", reason: "the measure value date figée cannot be read" });
  });

  it("never shows a value when printed", () => {
    const values = readMeasureValues(measureRoot(), env);
    for (const shown of [String(values), JSON.stringify(values), inspect(values, { depth: 5 })]) {
      expect(shown).not.toContain(value("ARCHIVE_TOKEN"));
      expect(shown).not.toContain(SALT);
    }
  });
});

describe("boundary of the value probe", () => {
  const PILE = join(ROOT, "runner/provided-stack");
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(dir, entry.name)) : /\.(ts|mjs)$/.test(entry.name) ? [join(dir, entry.name)] : []));

  // Imports relatifs (`from`, import nu, `import()`), suivis de proche en proche
  // depuis le code de la pile.
  function reachable(start: string[]): Set<string> {
    const seen = new Set<string>();
    const queue = [...start];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const match of readFileSync(file, "utf8").matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']+)["']/g)) queue.push(resolve(dirname(file), match[1]!));
    }
    return seen;
  }

  it("is not imported by the code of the provided stack", () => {
    const files = [...reachable(sources(PILE))].map((file) => file.slice(ROOT.length + 1));
    expect(files.length).toBeGreaterThan(3);
    expect(files.filter((file) => file.includes("value-probe"))).toEqual([]);
  });

  it("is the only reader of the measure values: the code of the provided stack names none of their sources", () => {
    // Le code seul : les commentaires peuvent nommer ces sources pour dire qu'il ne les lit pas.
    const code = (file: string) => readFileSync(file, "utf8").replace(/^\s*(\/\/|#).*$/gm, "");
    const readers = sources(PILE).filter((file) => /process\.env|readBenchEnv|\.dev-archive-salt|["'`]\.env["'`]/.test(code(file)));
    expect(readers).toEqual([]);
  });
});
