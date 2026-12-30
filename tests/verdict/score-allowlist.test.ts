// Liste blanche des fichiers de score/ entre G1 et G2, et chemins de mesure
// gelés avec eux (spec 07, « Les trois protections du verdict », point 1 ;
// revue de conception de #325, validée par Karim le 15/12 ; modifications
// du 15/12 et du 16/12) : tous les commits depuis G1, branches des PR
// comprises, fusions lues par rapport à chaque parent (A1), hors les
// corrections admises, épinglées, et les bases d'avis (A2, A3), sans
// détection des déplacements (A4), avec les fichiers qu'importent les
// fichiers surveillés et les paquets de mesure (A5), et jamais « rien à
// contrôler » sur un historique incomplet (A6).
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, readFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import {
  ADMITTED_FIXES,
  type AllowlistHistory,
  BEFORE_AS_IS_CAMPAIGN,
  checkScoreAllowlist,
  G1,
  type HistoryCommit,
  lockEntries,
  PINNED_VERSIONS,
  readAsIsCampaign,
  SCORE_ALLOWLIST,
  scoreAllowlistHistory,
  WATCHED_IMPORTS,
} from "../../scripts/score-allowlist.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=witness", "-c", "user.email=witness@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("the allowlist of score/ (pure rule)", () => {
  const [m270, m272] = ADMITTED_FIXES.map(({ commit }) => commit) as [string, string];
  const [{ commit: m296 }] = BEFORE_AS_IS_CAMPAIGN;
  const campaign = { benchCommit: "bench", admittedFixes: ADMITTED_FIXES.map(({ commit, pr }) => ({ commit, pr })) };
  // Une histoire linéaire : G1, #270, #272, #296, puis les commits du test.
  const order = [G1, m270, m272, m296, "bench"];
  const history = (commits: HistoryCommit[], overrides: Partial<AllowlistHistory> = {}): AllowlistHistory => ({
    shallow: false,
    head: "head",
    hasCommit: () => true,
    isAncestor: (ancestor, descendant) => {
      const [a, d] = [order.indexOf(ancestor), order.indexOf(descendant)];
      return a < 0 ? false : d < 0 ? true : a <= d;
    },
    commits: () => commits,
    branchOf: (merge) => (merge === m270 ? [m270, "b270"] : merge === m272 ? [m272, "b272a", "b272b"] : merge === m296 ? [m296, "b296"] : [merge]),
    version: (commit, path) => `${path}@${commit}`,
    ...overrides,
  });
  const change = (path: string, status = "M") => ({ status, path });
  const commit = (id: string, changes: ReturnType<typeof change>[], parents = [`${id}^`]): HistoryCommit => ({ commit: id, parents, changes });
  const known = [
    commit("b270", [change("score/cost.ts")]),
    commit("b272a", [change("score/gateway-models.ts"), change("score/model-routes.ts", "A")]),
    commit("b296", [change(".github/workflows/measures.yml"), change("scripts/run-measure-case.ts")]),
    commit("advisory", [change("score/maven/db.json"), change("gates/tools/osv/db.json")]),
  ];

  it("accepts the files of the list, added, changed or deleted, and names what it examined", () => {
    const report = checkScoreAllowlist(history([...known, commit("c1", [change("score/freeze.ts"), change("score/conditions.ts", "A"), change("score/kit-campaign.ts", "D")])]), campaign);
    expect(report.examined).toEqual(["b270", "b272a", "b296", "advisory", "c1"]);
    expect(report.excluded).toEqual([m270, "b270", m272, "b272a", "b272b"]);
    expect(report.beforeCampaign).toEqual([m296, "b296"]);
  });

  it("refuses a change of score/hypothesis.ts, of a file outside the list, and a new file outside the list", () => {
    for (const path of ["score/hypothesis.ts", "score/hypothesis.json", "score/tool-profile.json", "score/profile.ts", "score/maven/legacy-dependencies.txt"]) {
      expect(() => checkScoreAllowlist(history([...known, commit("c1", [change(path)])]), campaign)).toThrow(`Commit c1 changes ${path}`);
    }
    expect(() => checkScoreAllowlist(history([...known, commit("c1", [change("score/new.ts", "A")])]), campaign)).toThrow("Commit c1 changes score/new.ts");
  });

  it("refuses a move out of a file outside the list, even into the list (A4)", () => {
    expect(() => checkScoreAllowlist(history([...known, commit("c1", [change("score/hypothesis.ts", "D"), change("score/conditions.ts", "A")])]), campaign)).toThrow("Commit c1 changes score/hypothesis.ts");
  });

  it("accepts the advisory databases only changed, never deleted (A3)", () => {
    for (const path of ["score/maven/db.json", "gates/tools/osv/db.json"]) {
      expect(() => checkScoreAllowlist(history([...known, commit("c1", [change(path, "D")])]), campaign)).toThrow(`Commit c1 changes ${path}`);
    }
  });

  it("refuses a change of gates/, oracle/, the legacy, the AS-IS kit and the measure paths", () => {
    for (const path of ["gates/audit.ts", "oracle/collect.ts", "fixtures/legacy-app/pom.xml", "prompts/as-is/brief.md", "runner/schemas/candidate-1.schema.json", "fixtures/runtime-image/Dockerfile", "fixtures/users.json", "docker-compose.yml", ".github/workflows/measures.yml", ".env", "fixtures/archive-service/server.ts", "fixtures/browser/server.mjs", "fixtures/reference-candidate/server.js", "fixtures/calibration-candidate/candidate.json"]) {
      expect(() => checkScoreAllowlist(history([...known, commit("c1", [change(path)])]), campaign)).toThrow(`Commit c1 changes ${path}`);
    }
  });

  it("refuses a change of a file that the watched files import, such as runner/verdict.ts, which writes the category of a run", () => {
    for (const path of ["runner/verdict.ts", "runner/measure.ts", "shared/digest.ts", "scripts/run-measure-case.ts"]) {
      expect(() => checkScoreAllowlist(history([...known, commit("c1", [change(path)])]), campaign)).toThrow(`Commit c1 changes ${path}`);
    }
  });

  // Relecture Gemini de #329, point 1.
  it("reads a merge against each parent: a version that is not the one of its latest anchor fails", () => {
    const merge = (version: string) => history([...known, commit("m1", [change("score/hypothesis.ts")], ["p1", "p2"])], { version: (at, path) => (at === "m1" ? version : `${path}@${at}`) });
    // La version de la dernière ancre que contient la fusion : #296.
    expect(() => checkScoreAllowlist(merge(`score/hypothesis.ts@${m296}`), campaign)).not.toThrow();
    expect(() => checkScoreAllowlist(merge(`score/hypothesis.ts@${G1}`), campaign)).toThrow("Commit m1 changes score/hypothesis.ts");
    expect(() => checkScoreAllowlist(merge("score/hypothesis.ts@before-G1"), campaign)).toThrow("Commit m1 changes score/hypothesis.ts");
  });

  it("refuses a commit of a single parent, even back to a legitimate version", () => {
    const back = history([...known, commit("c1", [change("score/hypothesis.ts")])], { version: (at, path) => (at === "c1" ? `${path}@${G1}` : `${path}@${at}`) });
    expect(() => checkScoreAllowlist(back, campaign)).toThrow("Commit c1 changes score/hypothesis.ts");
  });

  it("excludes the branch of #296 for its measure paths only, and only before the bench commit of the AS-IS campaign", () => {
    expect(() => checkScoreAllowlist(history([...known, commit("c1", [change("score/freeze.ts")])]), campaign)).not.toThrow();
    expect(() => checkScoreAllowlist(history([commit("b296", [change("gates/audit.ts")])]), campaign)).toThrow("Commit b296 changes gates/audit.ts");
    expect(() => checkScoreAllowlist(history(known), { ...campaign, benchCommit: G1 })).toThrow(`Admitted change ${m296} (PR 296) is not before the bench commit`);
  });

  // L'extension au témoin de compte (#316, revue de conception, cas 1).
  it("accepts scripts/candidate-input.ts at one pinned version only, that of this tree", () => {
    const path = "scripts/candidate-input.ts";
    const at = (version: string) => history([...known, commit("c1", [change(path)])], { version: (id, file) => (id === "c1" ? version : `${file}@${id}`) });
    const here = execFileSync("git", ["hash-object", path], { cwd: ROOT, encoding: "utf8" }).trim();
    expect(PINNED_VERSIONS[path]).toEqual([here]);
    expect(() => checkScoreAllowlist(at(here), campaign)).not.toThrow();
    expect(() => checkScoreAllowlist(at("another"), campaign)).toThrow(`Commit c1 changes ${path}`);
  });

  it("accepts a file created after G1 by the PR of #325 at its pinned version only", () => {
    const [path, [pinned]] = Object.entries(PINNED_VERSIONS)[0] as [string, string[]];
    const at = (version: string) => history([...known, commit("c1", [change(path, "A")])], { version: (id, file) => (id === "c1" ? version : `${file}@${id}`) });
    expect(() => checkScoreAllowlist(at(pinned as string), campaign)).not.toThrow();
    expect(() => checkScoreAllowlist(at("another"), campaign)).toThrow(`Commit c1 changes ${path}`);
  });

  it("refuses a change of the entries of the measure packages in package-lock.json, and only that", () => {
    const lock = (entries: string) => history([...known, commit("c1", [change("package-lock.json")])], { version: (id, path) => (path === "package-lock.json" ? (id === "c1" ? entries : "same") : `${path}@${id}`) });
    expect(() => checkScoreAllowlist(lock("same"), campaign)).not.toThrow();
    expect(() => checkScoreAllowlist(lock("other"), campaign)).toThrow("Commit c1 changes the entries of the measure packages in package-lock.json");
  });

  it("pins the admitted fixes: the AS-IS campaign must name the same commits", () => {
    expect(() => checkScoreAllowlist(history(known), { ...campaign, admittedFixes: campaign.admittedFixes.slice(0, 1) })).toThrow("are pinned");
    expect(() => checkScoreAllowlist(history(known), { ...campaign, admittedFixes: [...campaign.admittedFixes, { commit: "m300", pr: 300 }] })).toThrow("are pinned");
    expect(() => checkScoreAllowlist(history(known), { ...campaign, admittedFixes: [{ commit: "other", pr: 270 }, { commit: m272, pr: 272 }] })).toThrow("are pinned");
    expect(readAsIsCampaign(ROOT).admittedFixes.map(({ commit: id, pr }) => ({ pr, commit: id }))).toEqual(ADMITTED_FIXES);
  });

  it("refuses an incomplete history, never « nothing to check » (A6)", () => {
    expect(() => checkScoreAllowlist(history(known, { shallow: true }), campaign)).toThrow("The repository is shallow");
    expect(() => checkScoreAllowlist(history(known, { hasCommit: (id) => id !== G1 }), campaign)).toThrow(`G1 ${G1} is not in the repository`);
    expect(() => checkScoreAllowlist(history(known, { isAncestor: (ancestor) => ancestor !== G1 }), campaign)).toThrow(`G1 ${G1} is not an ancestor of head`);
    expect(() => checkScoreAllowlist(history(known, { hasCommit: (id) => id !== m272 }), campaign)).toThrow(`Admitted change ${m272} (PR 272) is not in the repository`);
    expect(() => checkScoreAllowlist(history(known, { isAncestor: (ancestor, descendant) => !(ancestor === G1 && descendant === m270) }), campaign)).toThrow(`Admitted change ${m270} (PR 270) is not between G1`);
    expect(() => checkScoreAllowlist(history([]), campaign)).toThrow("No commit changes score/ since G1");
  });
});

describe("the entries of the measure packages in package-lock.json", () => {
  it("follow the dependencies, optional ones and peers, nested first as npm resolves them", () => {
    const lock = {
      packages: {
        "": {},
        "node_modules/a": { version: "1", dependencies: { b: "1" }, peerDependencies: { p: "1" }, optionalDependencies: { missing: "1" } },
        "node_modules/a/node_modules/b": { version: "2" },
        "node_modules/b": { version: "1" },
        "node_modules/p": { version: "1" },
        "node_modules/unrelated": { version: "1" },
      },
    };
    expect(Object.keys(lockEntries(lock, ["a"]))).toEqual(["node_modules/a", "node_modules/a/node_modules/b", "node_modules/p"]);
    expect(() => lockEntries(lock, ["absent"])).toThrow("has no entry for measure package absent");
  });
});

describe("the allowlist and its lists", () => {
  // Un fichier à ajouter à la liste rouvre la spec : la liste du script est
  // celle de la spec 07, relue dans son texte.
  it("is the list of spec 07, read in its text", () => {
    const spec = readFileSync(join(ROOT, "docs/specs/07-cadrage.md"), "utf8");
    const section = spec.slice(spec.indexOf("1. **Liste blanche.**"), spec.indexOf("La CI refuse tout autre fichier"));
    const names = [...section.matchAll(/`([a-z-]+\.ts)`/g)].map(([, name]) => `score/${name}`);
    expect(names.toSorted()).toEqual([...SCORE_ALLOWLIST].toSorted());
  });

  // Un fichier de runner/, shared/ ou scripts/ que score/ importe, même pour
  // ses seuls types, est bloqué : runner/verdict.ts écrit la catégorie, donc k.
  it("blocks every file of runner/, shared/ and scripts/ that score/ imports, even for its types only", () => {
    const blocked = new Set<string>(WATCHED_IMPORTS);
    const imported = execFileSync("git", ["grep", "-h", "-o", "-E", 'from "\\.\\./(runner|shared|scripts)/[^"]+"', "--", "score/"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/^from "\.\.\//, "").replace(/"$/, ""));
    expect(imported).toContain("runner/verdict.ts");
    for (const path of imported) expect(blocked.has(path), path).toBe(true);
  });
});

describe("the allowlist on the history of this repository", () => {
  it("holds from G1 to head, with the admitted fixes of the AS-IS campaign", () => {
    const report = checkScoreAllowlist(scoreAllowlistHistory(ROOT), readAsIsCampaign(ROOT));
    // Les commits relevés le 16/12 : branches de #270 et #272, base d'avis du
    // 11/12, branche de #296 (#293) et la fusion de #295, qui contient #296.
    expect(report.examined).toEqual(expect.arrayContaining(["2110c7e", "4231e31", "4a1951d", "ea6bf5e", "32dfa92", "b6d3c60", "97f935f"].map((short) => expect.stringMatching(new RegExp(`^${short}`)))));
  });
});

// Retrait de 17 clones : 2,0 s en série et 1,5 s en parallèle en local
// (relevé du 17/12) ; plus de 10 s en série en CI.
const CLEANUP_TIMEOUT_MS = 120_000;

// Témoins sur un vrai dépôt : un clone local de celui-ci, à la tête courante.
describe("the allowlist witnesses, on a clone of this repository", () => {
  // Un seul dossier parent, dont les clones sont retirés en parallèle. Le délai
  // du hook est propre au nettoyage : en CI, retirer les clones l'un après
  // l'autre dépassait les 10 s par défaut, alors que tous les tests passaient
  // (CI de #334, deux fois). Aucune assertion ni aucun témoin ne change.
  const parent = mkdtempSync(join(tmpdir(), "mb-allowlist-"));
  afterAll(async () => {
    await Promise.all((await readdir(parent)).map((name) => rm(join(parent, name), { recursive: true, force: true })));
    await rm(parent, { recursive: true, force: true });
  }, CLEANUP_TIMEOUT_MS);
  const head = git(ROOT, "rev-parse", "HEAD");
  // Clone partagé (les objets restent ceux de ce dépôt) : la tête courante y
  // est, même détachée comme la référence de fusion d'une PR en CI.
  const clone = () => {
    const dir = mkdtempSync(join(parent, "clone-"));
    git(tmpdir(), "clone", "-q", "--shared", "--no-checkout", ROOT, dir);
    git(dir, "checkout", "-q", "--detach", head);
    return dir;
  };
  const check = (dir: string) => checkScoreAllowlist(scoreAllowlistHistory(dir), readAsIsCampaign(dir));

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
    // -f : score/conditions.ts, de la liste, sera créé à l'étape 7.
    git(dir, "mv", "-f", "score/hypothesis.ts", "score/conditions.ts");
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
    const dir = mkdtempSync(join(parent, "shallow-"));
    git(tmpdir(), "clone", "-q", "--depth", "50", "--branch", "witness-shallow", `file://${source}`, dir);
    expect(git(dir, "rev-parse", "--is-shallow-repository")).toBe("true");
    expect(() => check(dir)).toThrow(/shallow/);
  });

  // Relecture Gemini de #329, point 1 : une branche partie avant G1, fusionnée
  // en gardant sa version d'un fichier surveillé. `--cc` ne la voit pas : la
  // fusion est identique à l'un de ses parents.
  it("fails on a merge that restores a version of score/hypothesis.ts from before G1", () => {
    const dir = clone();
    const last = git(dir, "log", "-1", "--format=%H", G1, "--", "score/hypothesis.ts");
    git(dir, "switch", "-q", "-c", "old", `${last}^`);
    writeFileSync(join(dir, "witness.txt"), "old branch\n");
    git(dir, "add", "witness.txt");
    git(dir, "commit", "-q", "-m", "witness: a branch from before G1");
    git(dir, "checkout", "-q", "--detach", head);
    git(dir, "merge", "-q", "--no-ff", "--no-commit", "-X", "theirs", "old");
    git(dir, "checkout", "old", "--", "score/hypothesis.ts");
    git(dir, "commit", "-q", "-m", "witness: merge the old branch, its score/hypothesis.ts kept");
    expect(git(dir, "diff", "--name-only", "HEAD^2", "HEAD", "--", "score/hypothesis.ts")).toBe("");
    expect(() => check(dir)).toThrow(/changes score\/hypothesis\.ts/);
  });

  for (const path of ["gates/accessibility.ts", "oracle/cli.ts", "fixtures/legacy-app/pom.xml", "prompts/as-is/brief.md", "runner/schemas/candidate-1.schema.json", "fixtures/users.json", "docker-compose.yml", ".github/workflows/measures.yml", "scripts/run-measure-case.ts", "runner/measure-command.ts", ".env", "fixtures/archive-service/server.ts", "fixtures/browser/server.mjs", "fixtures/reference-candidate/server.js", "fixtures/calibration-candidate/candidate.json"]) {
    it(`fails on a change of ${path}`, () => {
      const dir = clone();
      writeFileSync(join(dir, path), `${readFileSync(join(dir, path), "utf8")}\n`);
      git(dir, "commit", "-q", "-am", `witness: change ${path}`);
      expect(() => check(dir)).toThrow(new RegExp(`changes ${path.replaceAll(".", "\\.").replaceAll("/", "\\/")}`));
    });
  }

  // La branche measure de runner/cli.ts, que lance scripts/measure-process.ts
  // (relecture ciblée de Gemini sur 1321027, point 2).
  const editCli = (dir: string, from: string, to: string) => {
    const text = readFileSync(join(dir, "runner/cli.ts"), "utf8");
    expect(text).toContain(from);
    writeFileSync(join(dir, "runner/cli.ts"), text.replace(from, to));
    git(dir, "commit", "-q", "-am", `witness: ${from} becomes ${to}`);
  };

  it("fails when the measure branch of runner/cli.ts no longer passes --counted", () => {
    const dir = clone();
    editCli(dir, "counted: values.counted,", "counted: false,");
    expect(() => check(dir)).toThrow(/changes the measure branch of runner\/cli\.ts/);
  });

  it("fails when another branch of runner/cli.ts takes the measure command first", () => {
    const dir = clone();
    editCli(dir, 'if (positionals[0] === "agent-run") {', 'if (positionals[0] === "measure") process.exit(0);\nif (positionals[0] === "agent-run") {');
    expect(() => check(dir)).toThrow(/changes the measure branch of runner\/cli\.ts/);
  });

  it("fails when the --counted option of runner/cli.ts changes", () => {
    const dir = clone();
    editCli(dir, 'counted: { type: "boolean" }', 'counted: { type: "boolean", default: false }');
    expect(() => check(dir)).toThrow(/changes the measure branch of runner\/cli\.ts/);
  });

  it("passes on a change of runner/cli.ts outside its measure branch, such as a new option of agent-run", () => {
    const dir = clone();
    editCli(dir, 'build: { type: "string" } } });', 'build: { type: "string" }, "build-provided-stack": { type: "boolean" } } });');
    editCli(dir, '"       migrabench report",', '"       migrabench agent-run --build-provided-stack",\n  "       migrabench report",');
    expect(() => check(dir)).not.toThrow();
  });

  it("fails on a change of the version of a measure package in package-lock.json", () => {
    const dir = clone();
    const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8")) as { packages: Record<string, { version: string }> };
    (lock.packages["node_modules/axe-core"] as { version: string }).version = "4.14.1";
    writeFileSync(join(dir, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
    git(dir, "commit", "-q", "-am", "witness: bump axe-core");
    expect(() => check(dir)).toThrow(/changes the entries of the measure packages in package-lock\.json/);
  });

  it("passes on a change of package-lock.json outside the measure packages", () => {
    const dir = clone();
    const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8")) as { packages: Record<string, { version: string }> };
    (lock.packages["node_modules/vitest"] as { version: string }).version = "0.0.0-witness";
    writeFileSync(join(dir, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
    git(dir, "commit", "-q", "-am", "witness: change a test dependency");
    expect(() => check(dir)).not.toThrow();
  });

  it("passes on a deleted file of the list (A4)", () => {
    const dir = clone();
    unlinkSync(join(dir, "score/kit-campaign.ts"));
    git(dir, "commit", "-q", "-am", "witness: delete a file of the list");
    expect(() => check(dir)).not.toThrow();
  });
});
