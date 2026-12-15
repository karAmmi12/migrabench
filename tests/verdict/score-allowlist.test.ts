// Liste blanche des fichiers de score/ entre G1 et G2 (spec 07, « Les trois
// protections du verdict », point 1 ; revue de conception de #325, validée
// par Karim le 15/12) : tous les commits depuis G1, branches des PR
// comprises (A1), hors les deux corrections admises et la base d'avis (A2,
// A3), sans détection des déplacements (A4), avec les fichiers hors de score/
// qu'importe le score (A5, option b), et jamais « rien à contrôler » sur un
// historique incomplet (A6).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import {
  type AllowlistHistory,
  checkScoreAllowlist,
  G1,
  IMPORTED_OUTSIDE_SCORE,
  MEASURE_WRITERS,
  measureWriters,
  scoreAllowlistHistory,
  outsideImports,
  readAdmittedFixes,
  SCORE_ALLOWLIST,
} from "../../scripts/score-allowlist.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=witness", "-c", "user.email=witness@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("the allowlist of score/ (pure rule)", () => {
  const admitted = [{ commit: "m270", pr: 270 }, { commit: "m272", pr: 272 }];
  const history = (commits: ReturnType<AllowlistHistory["commits"]>, overrides: Partial<AllowlistHistory> = {}): AllowlistHistory => ({
    shallow: false,
    head: "head",
    hasCommit: () => true,
    isAncestor: () => true,
    commits: () => commits,
    branchOf: (merge) => (merge === "m270" ? ["m270", "b270"] : merge === "m272" ? ["m272", "b272a", "b272b"] : [merge]),
    ...overrides,
  });
  const change = (path: string, status = "M") => ({ status, path });
  const known = [
    { commit: "b270", changes: [change("score/cost.ts")] },
    { commit: "b272a", changes: [change("score/gateway-models.ts"), change("score/model-routes.ts", "A")] },
    { commit: "advisory", changes: [change("score/maven/db.json")] },
  ];

  it("accepts the files of the list, added, changed or deleted, and names what it examined", () => {
    const report = checkScoreAllowlist(history([...known, { commit: "c1", changes: [change("score/freeze.ts"), change("score/conditions.ts", "A"), change("score/kit-campaign.ts", "D")] }]), admitted);
    expect(report.examined).toEqual(["b270", "b272a", "advisory", "c1"]);
    expect(report.excluded).toEqual(["m270", "b270", "m272", "b272a", "b272b"]);
  });

  it("refuses a change of score/hypothesis.ts, of a file outside the list, and a new file outside the list", () => {
    for (const path of ["score/hypothesis.ts", "score/hypothesis.json", "score/tool-profile.json", "score/profile.ts", "score/maven/legacy-dependencies.txt"]) {
      expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change(path)] }]), admitted)).toThrow(`Commit c1 changes ${path}`);
    }
    expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change("score/new.ts", "A")] }]), admitted)).toThrow("Commit c1 changes score/new.ts");
  });

  it("refuses a move out of a file outside the list, even into the list (A4)", () => {
    expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change("score/hypothesis.ts", "D"), change("score/conditions.ts", "A")] }]), admitted)).toThrow("Commit c1 changes score/hypothesis.ts");
  });

  it("accepts the advisory database only changed, never deleted (A3)", () => {
    expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change("score/maven/db.json", "D")] }]), admitted)).toThrow("Commit c1 changes score/maven/db.json");
  });

  it("refuses a change of a file outside score/ that the score imports (A5)", () => {
    const [imported] = IMPORTED_OUTSIDE_SCORE;
    expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change(imported as string)] }]), admitted)).toThrow(`Commit c1 changes ${imported}`);
  });

  it("refuses a change of the code that writes measure.json, whose fields the score reads", () => {
    for (const path of ["runner/verdict.ts", "runner/candidate-usage.ts", "runner/measure.ts", "runner/measure-record.ts"]) {
      expect(() => checkScoreAllowlist(history([...known, { commit: "c1", changes: [change(path)] }]), admitted)).toThrow(`Commit c1 changes ${path}`);
    }
  });

  it("excludes only the two admitted fixes of PR 270 and 272, and their branches (A2)", () => {
    expect(() => checkScoreAllowlist(history(known), [admitted[0] as (typeof admitted)[number]])).toThrow("The admitted fixes are PR 270, where 270, 272 are expected");
    expect(() => checkScoreAllowlist(history(known), [...admitted, { commit: "m300", pr: 300 }])).toThrow("where 270, 272 are expected");
  });

  it("refuses an incomplete history, never « nothing to check » (A6)", () => {
    expect(() => checkScoreAllowlist(history(known, { shallow: true }), admitted)).toThrow("The repository is shallow");
    expect(() => checkScoreAllowlist(history(known, { hasCommit: (commit) => commit !== G1 }), admitted)).toThrow(`G1 ${G1} is not in the repository`);
    expect(() => checkScoreAllowlist(history(known, { isAncestor: (ancestor) => ancestor !== G1 }), admitted)).toThrow(`G1 ${G1} is not an ancestor of head`);
    expect(() => checkScoreAllowlist(history(known, { hasCommit: (commit) => commit !== "m272" }), admitted)).toThrow("Admitted fix m272 (PR 272) is not in the repository");
    expect(() => checkScoreAllowlist(history(known, { isAncestor: (ancestor, descendant) => !(ancestor === G1 && descendant === "m270") }), admitted)).toThrow("Admitted fix m270 (PR 270) is not between G1");
    expect(() => checkScoreAllowlist(history([]), admitted)).toThrow("No commit changes score/ since G1");
  });
});

describe("the list of files outside score/ that the score imports (A5)", () => {
  it("is the closure of the runtime imports of score/ at head, without runner/agents/ and runner/agent-run/", () => {
    expect(outsideImports(ROOT)).toEqual([...IMPORTED_OUTSIDE_SCORE]);
  });

  // Un fichier à ajouter à la liste rouvre la spec : la liste du script est
  // celle de la spec 07, relue dans son texte.
  it("is the list of spec 07, read in its text", () => {
    const spec = readFileSync(join(ROOT, "docs/specs/07-cadrage.md"), "utf8");
    const section = spec.slice(spec.indexOf("1. **Liste blanche.**"), spec.indexOf("La CI refuse tout autre fichier"));
    const names = [...section.matchAll(/`([a-z-]+\.ts)`/g)].map(([, name]) => `score/${name}`);
    expect(names.toSorted()).toEqual([...SCORE_ALLOWLIST].toSorted());
  });

});

describe("the code that writes the measure files the score reads (review of #329)", () => {
  it("is the closure of the runtime imports of runner/measure.ts, outside gates/, oracle/ and score/", () => {
    expect(measureWriters(ROOT)).toEqual([...MEASURE_WRITERS]);
  });

  // Un fichier de runner/ ou de shared/ que score/ importe, même pour ses
  // seuls types, est bloqué : runner/verdict.ts écrit la catégorie, donc k.
  it("holds every file outside gates/, oracle/ and score/ that score/ imports, even for its types only", () => {
    const blocked = new Set<string>([...IMPORTED_OUTSIDE_SCORE, ...MEASURE_WRITERS]);
    const imported = execFileSync("git", ["grep", "-h", "-o", "-E", 'from "\\.\\./(runner|shared|scripts)/[^"]+"', "--", "score/"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/^from "\.\.\//, "").replace(/"$/, ""));
    expect(imported).toContain("runner/verdict.ts");
    for (const path of imported) expect(blocked.has(path), path).toBe(true);
  });
});

describe("the lists of blocked files", () => {
  it("names only files of the repository, none under score/", () => {
    for (const path of [...IMPORTED_OUTSIDE_SCORE]) expect(path.startsWith("score/")).toBe(false);
    for (const path of SCORE_ALLOWLIST) expect(path.startsWith("score/")).toBe(true);
  });
});

describe("the allowlist on the history of this repository", () => {
  it("holds from G1 to head, with the admitted fixes of the AS-IS campaign", () => {
    const report = checkScoreAllowlist(scoreAllowlistHistory(ROOT), readAdmittedFixes(ROOT));
    // Les commits de score/ relevés le 15/12 : branches de #270 et #272, base
    // d'avis du 11/12.
    expect(report.examined).toEqual(expect.arrayContaining(["2110c7e", "4231e31", "4a1951d", "ea6bf5e"].map((short) => expect.stringMatching(new RegExp(`^${short}`)))));
  });
});

// Témoins sur un vrai dépôt : un clone local de celui-ci, à la tête courante.
describe("the allowlist witnesses, on a clone of this repository", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const head = git(ROOT, "rev-parse", "HEAD");
  // Clone partagé (les objets restent ceux de ce dépôt) : la tête courante y
  // est, même détachée comme la référence de fusion d'une PR en CI.
  const clone = () => {
    const dir = mkdtempSync(join(tmpdir(), "mb-allowlist-"));
    dirs.push(dir);
    git(tmpdir(), "clone", "-q", "--shared", "--no-checkout", ROOT, dir);
    git(dir, "checkout", "-q", "--detach", head);
    return dir;
  };
  const check = (dir: string) => checkScoreAllowlist(scoreAllowlistHistory(dir), readAdmittedFixes(dir));

  it("fails on a change of score/hypothesis.ts", () => {
    const dir = clone();
    writeFileSync(join(dir, "score/hypothesis.ts"), `${readFileSync(join(dir, "score/hypothesis.ts"), "utf8")}\n`);
    git(dir, "commit", "-q", "-am", "witness: change the rule of the verdict");
    expect(() => check(dir)).toThrow(/changes score\/hypothesis\.ts/);
  });

  it("fails on a new file outside the list", () => {
    const dir = clone();
    writeFileSync(join(dir, "score/shortcut.ts"), "export const shortcut = 1;\n");
    git(dir, "add", "score/shortcut.ts");
    git(dir, "commit", "-q", "-m", "witness: new file of score/");
    expect(() => check(dir)).toThrow(/changes score\/shortcut\.ts/);
  });

  it("fails on a rename of score/hypothesis.ts into a file of the list", () => {
    const dir = clone();
    git(dir, "mv", "score/hypothesis.ts", "score/conditions.ts");
    git(dir, "commit", "-q", "-m", "witness: rename");
    expect(() => check(dir)).toThrow(/changes score\/hypothesis\.ts/);
  });

  it("fails on a branch change of score/hypothesis.ts undone before its merge (A1)", () => {
    const dir = clone();
    git(dir, "switch", "-q", "-c", "witness");
    const original = readFileSync(join(dir, "score/hypothesis.ts"), "utf8");
    writeFileSync(join(dir, "score/hypothesis.ts"), `${original}\n`);
    git(dir, "commit", "-q", "-am", "witness: try a rule");
    writeFileSync(join(dir, "score/hypothesis.ts"), original);
    git(dir, "commit", "-q", "-am", "witness: undo it");
    git(dir, "checkout", "-q", "--detach", head);
    git(dir, "merge", "-q", "--no-ff", "-m", "witness: merge", "witness");
    expect(() => check(dir)).toThrow(/changes score\/hypothesis\.ts/);
  });

  it("fails on a change of a file outside score/ that the score imports (A5)", () => {
    const dir = clone();
    writeFileSync(join(dir, "shared/digest.ts"), `${readFileSync(join(dir, "shared/digest.ts"), "utf8")}\n`);
    git(dir, "commit", "-q", "-am", "witness: change an import of the score");
    expect(() => check(dir)).toThrow(/changes shared\/digest\.ts/);
  });

  it("fails on a change of runner/verdict.ts, which writes the category of a run", () => {
    const dir = clone();
    writeFileSync(join(dir, "runner/verdict.ts"), `${readFileSync(join(dir, "runner/verdict.ts"), "utf8")}\n`);
    git(dir, "commit", "-q", "-am", "witness: change the verdict of a measure");
    expect(() => check(dir)).toThrow(/changes runner\/verdict\.ts/);
  });

  it("passes on a change of a file of the list, the witness of the witnesses", () => {
    const dir = clone();
    writeFileSync(join(dir, "score/freeze.ts"), `${readFileSync(join(dir, "score/freeze.ts"), "utf8")}\n`);
    git(dir, "commit", "-q", "-am", "witness: change a file of the list");
    expect(() => check(dir)).not.toThrow();
  });

  // Un vrai clone superficiel (`git clone --depth`), de la tête courante mise
  // sur une branche du clone partagé.
  it("fails on a shallow clone, never « nothing to check »", () => {
    const source = clone();
    git(source, "switch", "-q", "-c", "witness-shallow");
    const dir = mkdtempSync(join(tmpdir(), "mb-allowlist-shallow-"));
    dirs.push(dir);
    git(tmpdir(), "clone", "-q", "--depth", "50", "--branch", "witness-shallow", `file://${source}`, dir);
    expect(git(dir, "rev-parse", "--is-shallow-repository")).toBe("true");
    expect(() => check(dir)).toThrow(/shallow/);
  });

  it("passes on a deleted file of the list (A4)", () => {
    const dir = clone();
    unlinkSync(join(dir, "score/kit-campaign.ts"));
    git(dir, "commit", "-q", "-am", "witness: delete a file of the list");
    expect(() => check(dir)).not.toThrow();
  });
});
