// Les refus des lancements cadrés, dans Git et sur GitHub (#312, spec 07 ;
// revue de conception, cas 5, 8 et 9, arbitrages de Karim du 15/12) :
// - un relevé refusé est commité sur une branche `conditions/…` depuis
//   origin/main, poussée, et sa PR est ouverte ; ni l'arbre de travail ni la
//   branche courante ne changent ;
// - tant que sa PR n'est pas fusionnée, tout lancement cadré est refusé ;
// - un écart sur origin/main, ou un run cadré substitué, les refuse pour de bon.
//
// Un relevé refusé d'un run compté va sous results/conditions/ ; celui d'un run
// de contrôle sous fixtures/control-runs/<configuration>/conditions/ : le score
// refuse sous results/conditions/ toute configuration hors campagne
// (score/campaign-checks.ts).
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONDITIONS_FILE } from "../../score/conditions.ts";
import { AGENT_RUN_FILE, type ConfigurationFile, WITH_FRAMING } from "../../score/configuration.ts";
import type { Host, Refusal } from "./host.ts";

const PREFIX = "conditions/";
const COUNTED = "results/conditions";
const CONTROL = "fixtures/control-runs";
const CONFIGURATIONS = "results/configurations";
const READING = new RegExp(`^(${COUNTED}/[^/]+|${CONTROL}/[^/]+/conditions)/[^/]+/${CONDITIONS_FILE.replace(".", "\\.")}$`);

// Le dossier d'un relevé refusé.
export function refusalFolder(configuration: string, control: boolean, stamp: string): string {
  return control ? `${CONTROL}/${configuration}/conditions/${stamp}` : `${COUNTED}/${configuration}/${stamp}`;
}

export interface RefusalHistory {
  readings(): { path: string; text: string }[];
  pending(): string[];
  substituted(): string[];
  publish(refusal: Refusal): void;
}

export function refusalHistory(root: string): RefusalHistory {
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
      return lines(run("git", ["ls-tree", "-r", "--name-only", "origin/main", "--", COUNTED, CONTROL]))
        .filter((path) => READING.test(path))
        .map((path) => ({ path, text: run("git", ["show", `origin/main:${path}`]) }));
    },

    pending() {
      const local = lines(run("git", ["for-each-ref", "--format=%(refname:lstrip=2)", `refs/heads/${PREFIX}`]));
      const remote = lines(run("git", ["ls-remote", "--heads", "origin", `refs/heads/${PREFIX}*`])).map((line) => (line.split("\t")[1] as string).slice("refs/heads/".length));
      const pulls = (JSON.parse(run("gh", ["pr", "list", "--state", "all", "--limit", "5000", "--json", "headRefName,state"])) as { headRefName: string; state: string }[]).filter(({ headRefName }) => headRefName.startsWith(PREFIX));
      const merged = new Set(pulls.filter(({ state }) => state === "MERGED").map(({ headRefName }) => headRefName));
      return [...new Set([...local, ...remote, ...pulls.map(({ headRefName }) => headRefName)])].filter((branch) => !merged.has(branch)).toSorted();
    },

    substituted() {
      fetch();
      // Un run dont la PR n'est pas encore fusionnée ne se lit que sur sa branche.
      const branches = lines(run("git", ["for-each-ref", "--format=%(refname)", "refs/heads/agent-run/", "refs/remotes/origin/agent-run/"])).filter((ref) => ref.includes(`-${WITH_FRAMING}/`));
      const listed = ["HEAD", "refs/remotes/origin/main", ...branches].flatMap((ref) =>
        lines(run("git", ["ls-tree", "--name-only", ref, "--", `${CONFIGURATIONS}/`]))
          .filter((path) => path.endsWith(".json"))
          .flatMap((path) => {
            const file = JSON.parse(run("git", ["show", `${ref}:${path}`])) as Partial<ConfigurationFile>;
            return file.framing === WITH_FRAMING ? (file.substituted ?? []) : [];
          }),
      );
      const controls = existsSync(join(root, CONTROL)) ? readdirSync(join(root, CONTROL), { withFileTypes: true }).filter((entry) => entry.isDirectory()) : [];
      const controlled = controls.flatMap(({ name }) =>
        readdirSync(join(root, CONTROL, name)).flatMap((launch) => {
          const path = `${CONTROL}/${name}/${launch}`;
          if (!existsSync(join(root, path, AGENT_RUN_FILE))) return [];
          // Seul le relevé d'un lancement cadré cite ses conditions.
          const record = JSON.parse(readFileSync(join(root, path, AGENT_RUN_FILE), "utf8")) as { outcome?: { kind?: string }; conditions?: unknown };
          return record.outcome?.kind === "substituted" && record.conditions !== undefined ? [path] : [];
        }),
      );
      return [...new Set([...listed, ...controlled])].toSorted();
    },

    publish({ branch, title, body, files }) {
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

// Ce qui refuse tout lancement cadré, avant de rien lire de la machine. Sans
// réponse de GitHub, un refus en attente ne se voit pas : refus aussi.
export function blockingRefusals(host: Host): string[] {
  try {
    const deviations = host.repo.refusedReadings().filter(({ path, text }) => {
      const { outcome } = JSON.parse(text) as { outcome?: unknown };
      if (outcome !== "deviation" && outcome !== "unverified") throw new Error(`${path} says ${String(outcome)}, where a refused reading says deviation or unverified`);
      return outcome === "deviation";
    });
    return [
      ...deviations.map(({ path }) => `${path} is a deviation: every framed launch is refused, even once the condition is restored; the reuse of the runs without framing is closed for the campaign`),
      ...host.repo.substitutedFramedRuns().map((path) => `${path} is a substituted framed run, a deviation: every framed launch is refused, the campaign is stopped`),
      ...host.repo.pendingRefusals().map((branch) => `The refused reading of branch ${branch} is not merged: merge its pull request before any framed launch`),
    ];
  } catch (error) {
    return [`The refused readings cannot be read, no framed launch goes without them: ${(error as Error).message}`];
  }
}
