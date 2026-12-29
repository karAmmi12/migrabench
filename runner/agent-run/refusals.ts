// Les refus des lancements cadrés, dans Git et sur GitHub (#312, spec 07 ;
// revue de conception, cas 5, 8 et 9, arbitrages de Karim du 15/12) :
// - un relevé refusé est commité sur une branche `conditions/…` depuis
//   origin/main, poussée, et sa PR est ouverte ; ni l'arbre de travail ni la
//   branche courante ne changent ;
// - tant que sa PR n'est pas fusionnée, tout lancement cadré est refusé ;
// - un écart sur origin/main, ou un run cadré, même interrompu, servi par un
//   autre modèle ou une autre version de l'outil, les refuse pour de bon.
//
// Un relevé refusé d'un run compté va sous results/conditions/ ; celui d'un run
// de contrôle sous fixtures/control-runs/<configuration>/conditions/ : le score
// refuse sous results/conditions/ toute configuration hors campagne
// (score/campaign-checks.ts).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONDITIONS_FILE, CONDITIONS_FORMAT, type ConditionsReading, type ConditionValues, PROBE_GATEWAY_FILE, readingCategory, refusedRequests, refusedServedConditions } from "../../score/conditions.ts";
import type { Host, Refusal, RefusedReading } from "./host.ts";

const PREFIX = "conditions/";
const COUNTED = "results/conditions";
const CONTROL = "fixtures/control-runs";
// Les relevés de lancement, dans ces dossiers.
const RECORD_FOLDERS = ["candidates", "results/interruptions", CONTROL];
const RECORD = /\/(provenance\/agent-run|interruption)\.json$/;
const READING = new RegExp(`^(${COUNTED}/[^/]+|${CONTROL}/[^/]+/conditions)/[^/]+/${CONDITIONS_FILE.replace(".", "\\.")}$`);

// Un refus gardé sur la machine ; le reste du dossier (.DS_Store) n'en est pas.
const KEPT = /^conditions-.+\.json$/;

// Le dossier d'un relevé refusé.
export function refusalFolder(configuration: string, control: boolean, stamp: string): string {
  return control ? `${CONTROL}/${configuration}/conditions/${stamp}` : `${COUNTED}/${configuration}/${stamp}`;
}

export interface RefusalHistory {
  readings(): RefusedReading[];
  pending(): string[];
  deviations(): string[];
  publish(refusal: Refusal): void;
}

// `stateDir` : hors du dépôt, commun aux worktrees. Un refus y est gardé avant
// toute commande Git, et bloque tant que son relevé n'est pas sur origin/main.
export function refusalHistory(root: string, stateDir: string): RefusalHistory {
  const run = (command: string, args: readonly string[], options: { input?: string; index?: string } = {}): string => {
    const result = spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...(options.input === undefined ? {} : { input: options.input }), ...(options.index === undefined ? {} : { env: { ...process.env, GIT_INDEX_FILE: options.index } }) });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0) throw new Error(`${command} ${args.slice(0, 2).join(" ")} failed (${result.status}): ${result.stderr.trim()}`);
    return result.stdout;
  };
  const lines = (text: string) => text.split("\n").filter((line) => line !== "");
  const fetch = () => void run("git", ["fetch", "--quiet", "origin"]);

  return {
    readings() {
      fetch();
      const paths = lines(run("git", ["ls-tree", "-r", "--name-only", "origin/main", "--", COUNTED, CONTROL]));
      const text = (path: string) => run("git", ["show", `origin/main:${path}`]);
      return paths
        .filter((path) => READING.test(path))
        .map((path) => {
          const probe = path.replace(/[^/]+$/, PROBE_GATEWAY_FILE);
          return { path, text: text(path), ...(paths.includes(probe) ? { probeGateway: text(probe) } : {}) };
        });
    },

    pending() {
      const local = lines(run("git", ["for-each-ref", "--format=%(refname:lstrip=2)", `refs/heads/${PREFIX}`]));
      const remote = lines(run("git", ["ls-remote", "--heads", "origin", `refs/heads/${PREFIX}*`])).map((line) => (line.split("\t")[1] as string).slice("refs/heads/".length));
      const pulls = (JSON.parse(run("gh", ["pr", "list", "--state", "all", "--limit", "5000", "--json", "headRefName,baseRefName,state"])) as { headRefName: string; baseRefName: string; state: string }[]).filter(({ headRefName, baseRefName }) => headRefName.startsWith(PREFIX) && baseRefName === "main");
      fetch();
      const kept = (existsSync(stateDir) ? readdirSync(stateDir) : []).filter((name) => KEPT.test(name)).flatMap((name) => {
        const { branch, files } = JSON.parse(readFileSync(join(stateDir, name), "utf8")) as Refusal;
        const onMain = lines(run("git", ["ls-tree", "-r", "--name-only", "origin/main", "--", ...Object.keys(files)]));
        return Object.entries(files).every(([path, content]) => onMain.includes(path) && run("git", ["show", `origin/main:${path}`]) === content) ? [] : [branch];
      });
      const merged = new Set(pulls.filter(({ state }) => state === "MERGED").map(({ headRefName }) => headRefName));
      const unmerged = [...local, ...remote, ...pulls.map(({ headRefName }) => headRefName)].filter((branch) => !merged.has(branch));
      return [...new Set([...unmerged, ...kept])].toSorted();
    },

    deviations() {
      fetch();
      // Toutes les branches : un run de contrôle reste sur la sienne, et celui
      // dont la PR n'est pas fusionnée aussi (revue de #312). Chaque arbre et
      // chaque fichier ne sont lus qu'une fois.
      const refs = ["HEAD", ...lines(run("git", ["for-each-ref", "--format=%(refname)", "refs/heads/", "refs/remotes/origin/"]))];
      const asked = RECORD_FOLDERS.flatMap((folder) => refs.map((ref) => ({ folder, object: `${ref}:${folder}` })));
      const trees = new Map<string, string>();
      lines(run("git", ["cat-file", "--batch-check"], { input: `${asked.map(({ object }) => object).join("\n")}\n` })).forEach((line, index) => {
        const [id = "", type] = line.split(" ");
        if (type === "tree") trees.set(id, (asked[index] as { folder: string }).folder);
      });
      const records = new Map<string, string>();
      for (const [tree, folder] of trees) {
        for (const line of lines(run("git", ["ls-tree", "-r", tree]))) {
          const [meta = "", path = ""] = line.split("\t");
          if (RECORD.test(path)) records.set(`${meta.split(" ")[2]} ${folder}/${path}`, `${folder}/${path}`);
        }
      }
      const found = [...records].flatMap(([key, path]) => {
        const record = JSON.parse(run("git", ["cat-file", "blob", key.split(" ")[0] as string])) as { conditions?: unknown; deviation?: unknown; outcome?: { kind?: string } };
        // Seul le relevé d'un lancement contrôlé (cadré, ou témoin de compte)
        // cite ses conditions.
        return record.conditions !== undefined && (record.deviation !== undefined || record.outcome?.kind === "substituted") ? [path.replace(RECORD, "")] : [];
      });
      return [...new Set(found)].toSorted();
    },

    publish(refusal) {
      const { branch, title, body, files } = refusal;
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(join(stateDir, `${branch.replaceAll("/", "-")}.json`), JSON.stringify(refusal, null, 2));
      const scratch = mkdtempSync(join(tmpdir(), "agent-run-refusal-"));
      const index = join(scratch, "index");
      try {
        // La branche locale d'abord : elle bloque même si GitHub ne répond pas.
        const base = run("git", ["rev-parse", "origin/main"]).trim();
        run("git", ["read-tree", base], { index });
        for (const [path, content] of Object.entries(files)) {
          const blob = run("git", ["hash-object", "-w", "--stdin"], { input: content }).trim();
          run("git", ["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`], { index });
        }
        const tree = run("git", ["write-tree"], { index }).trim();
        const commit = run("git", ["commit-tree", tree, "-p", base, "-m", `chore(conditions): ${title}`]).trim();
        run("git", ["branch", "--no-track", branch, commit]);
        run("git", ["push", "--quiet", "origin", `refs/heads/${branch}:refs/heads/${branch}`]);
        run("gh", ["pr", "create", "--base", "main", "--head", branch, "--title", title, "--body", body]);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  };
}

// La catégorie d'un relevé refusé, refaite comme le score la refait, sur ses
// valeurs et le journal de sa sonde (relecture de #337). Un écart l'est quoi
// qu'en dise le relevé ; tout autre désaccord avec lui lève, donc refuse.
function refusedCategory({ path, text, probeGateway }: RefusedReading): "deviation" | "unverified" {
  const reading = JSON.parse(text) as ConditionsReading;
  if (reading.format !== CONDITIONS_FORMAT || !Array.isArray(reading.conditions)) throw new Error(`${path} is not a reading in format ${CONDITIONS_FORMAT}`);
  if (reading.probe !== undefined && probeGateway === undefined) throw new Error(`${path} cites the log of its probe, which is not beside it`);
  const expected = Object.fromEntries(reading.conditions.map((entry) => [entry.name, entry.expected])) as ConditionValues;
  const served = probeGateway === undefined ? {} : refusedServedConditions(probeGateway, expected);
  const conditions = reading.conditions.map((entry) => (entry.name === "servedModels" && served.servedModels !== undefined ? { ...entry, found: served.servedModels } : entry));
  const category = readingCategory({ ...reading, conditions }, expected, probeGateway === undefined ? [] : refusedRequests(probeGateway));
  // Le relevé et le journal comptent tous deux : aucun ne cache l'écart de l'autre.
  if (category === "deviation" || readingCategory(reading, expected) === "deviation") return "deviation";
  if (category === "conforming" || reading.outcome !== category) throw new Error(`${path} says ${String(reading.outcome)}, where its values make it ${category}`);
  return category;
}

// Ce qui refuse tout lancement cadré, avant de rien lire de la machine. Sans
// réponse de GitHub, un refus en attente ne se voit pas : refus aussi.
export function blockingRefusals(host: Host): string[] {
  try {
    const deviations = host.repo.refusedReadings().filter((refused) => refusedCategory(refused) === "deviation");
    return [
      ...deviations.map(({ path }) => `${path} is a deviation: every framed launch is refused, even once the condition is restored; the reuse of the runs without framing is closed for the campaign`),
      ...host.repo.framedDeviations().map((path) => `${path} shows another model or another version of the tool, a deviation: every framed launch is refused, the campaign is stopped`),
      ...host.repo.pendingRefusals().map((branch) => `The refused reading of branch ${branch} is not merged: merge its pull request before any framed launch`),
    ];
  } catch (error) {
    return [`The refused readings cannot be read, no framed launch goes without them: ${(error as Error).message}`];
  }
}
