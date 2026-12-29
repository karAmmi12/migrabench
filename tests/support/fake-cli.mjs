// Faux `gh` et faux `git` du lanceur de la phase D (#293, revue de Gemini,
// point 8). Les tests les placent en tête du PATH sous les noms `gh` et `git`
// (tests/launch-phase-d.test.ts) ; chaque appel lit et réécrit l'état
// scénarisé du fichier MB_FAKE_STATE, et y consigne ses arguments.
//
// Ne connaît que les commandes du lanceur :
//   gh workflow run measures.yml --ref <branche> [-f candidate=<chemin>]
//   gh run list --workflow measures.yml [--event e] [--branch b] [--status s] [--limit n] --json <champs>
//   gh api repos/{owner}/{repo}/actions/runs/<id>
//   gh api repos/{owner}/{repo}/actions/runs/<id>/attempts/<n>/jobs?per_page=100
//   git fetch --quiet origin | rev-parse HEAD | rev-parse origin/<branche> | status --porcelain
//
// Pannes scénarisées (`fail`) : pour un genre d'appel (`dispatch`, `list`,
// `api`, `fetch`), les rangs d'appel (à partir de 1) qui sortent en erreur,
// comme un réseau coupé. `dispatch.killParentAt` : au n-ième lancement, le
// faux gh crée l'exécution puis tue le lanceur (SIGKILL), comme une coupure
// entre le lancement et l'écriture du journal. `hang` : pour un genre
// d'appel, les rangs qui ne répondent pas ; un lancement crée son exécution
// avant de bloquer.
import { readFileSync, writeFileSync, writeSync } from "node:fs";
import { basename } from "node:path";

const tool = process.env.MB_FAKE_TOOL ?? basename(process.argv[1] ?? "");
const args = process.argv.slice(2);
const file = process.env.MB_FAKE_STATE;
if (file === undefined) {
  process.stderr.write("MB_FAKE_STATE is not set\n");
  process.exit(2);
}
const state = JSON.parse(readFileSync(file, "utf8"));
state.calls ??= [];
state.counts ??= {};
state.runs ??= [];

function save() {
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
}

function count(kind) {
  state.counts[kind] = (state.counts[kind] ?? 0) + 1;
  return state.counts[kind];
}

function failing(kind, rank) {
  return (state.fail?.[kind] ?? []).includes(rank);
}

// Appel qui ne répond pas (`hang`) : le faux gh dort 10 s, au-delà du délai
// d'appel que les tests donnent au lanceur.
function hangs(kind, rank) {
  if (!(state.hang?.[kind] ?? []).includes(rank)) return;
  save();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
}

function out(value) {
  save();
  // Écriture synchrone : process.exit tronquerait une longue réponse dans un tube.
  writeSync(1, typeof value === "string" ? value : `${JSON.stringify(value)}\n`);
  process.exit(0);
}

function error(message, code = 1) {
  save();
  writeSync(2, `${message}\n`);
  process.exit(code);
}

function option(name) {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

// Heure de création d'une exécution : l'horloge du scénario, partie de
// l'heure réelle et avancée à chaque lancement, toujours après l'heure du
// lancement que le lanceur écrit au journal.
function tick() {
  state.clock = new Date(Math.floor((Date.parse(state.clock ?? new Date().toISOString()) + (state.dispatchStepMs ?? 66_000)) / 1000) * 1000).toISOString().replace(".000Z", "Z");
  return state.clock;
}

state.calls.push([tool, ...args]);

if (tool === "git") {
  const git = state.git ?? {};
  if (args[0] === "fetch") {
    if (failing("fetch", count("fetch"))) error("fatal: unable to access 'https://github.com/': Could not resolve host: github.com", 128);
    out("");
  }
  if (args[0] === "rev-parse" && args[1] === "HEAD") out(`${git.head}\n`);
  if (args[0] === "rev-parse" && args[1] === "origin/main") out(`${git.originMain}\n`);
  // Une branche publiée (`rehearse`, #317) : `git.branches`, par nom.
  if (args[0] === "rev-parse" && args[1].startsWith("origin/")) {
    const sha = git.branches?.[args[1].slice("origin/".length)];
    if (sha === undefined) error(`fatal: ambiguous argument '${args[1]}': unknown revision or path not in the working tree.`, 128);
    out(`${sha}\n`);
  }
  if (args[0] === "status" && args[1] === "--porcelain") out(git.porcelain ?? "");
  error(`fake git: unknown command ${args.join(" ")}`, 2);
}

if (args[0] === "workflow" && args[1] === "run") {
  const rank = count("dispatch");
  if (failing("dispatch", rank)) error("HTTP 502: Bad Gateway (https://api.github.com/repos/o/r/actions/workflows/measures.yml/dispatches)");
  const dispatch = state.dispatch ?? {};
  const branch = option("--ref");
  const run = {
    databaseId: state.nextId ?? 49_000_000_000,
    headSha: dispatch.headShaAt?.[rank] ?? (branch === "main" ? state.git?.originMain : state.git?.branches?.[branch]),
    headBranch: branch,
    event: "workflow_dispatch",
    status: "queued",
    createdAt: tick(),
    attempts: 1,
    candidate: option("-f")?.replace(/^candidate=/, "") ?? "",
    hiddenForLists: dispatch.hiddenForLists ?? 0,
  };
  state.nextId = run.databaseId + 1;
  state.runs.push(run);
  hangs("dispatch", rank);
  if (dispatch.killParentAt === rank) {
    save();
    process.kill(process.ppid, "SIGKILL");
    process.exit(0);
  }
  out(`https://github.com/o/r/actions/runs/${run.databaseId}\n`);
}

if (args[0] === "run" && args[1] === "list") {
  const listRank = count("list");
  hangs("list", listRank);
  if (failing("list", listRank)) error("error connecting to api.github.com");
  const fields = (option("--json") ?? "").split(",");
  const event = option("--event");
  const branch = option("--branch");
  const status = option("--status");
  const limit = Number(option("--limit") ?? 20);
  const runs = state.runs
    .filter((run) => {
      if (run.hiddenForLists > 0) {
        run.hiddenForLists -= 1;
        return false;
      }
      return true;
    })
    .filter((run) => (event === undefined || run.event === event) && (branch === undefined || run.headBranch === branch) && (status === undefined || run.status === status))
    .toSorted((a, b) => b.databaseId - a.databaseId)
    .slice(0, limit)
    .map((run) => Object.fromEntries(fields.map((field) => [field, run[field]])));
  out(runs);
}

if (args[0] === "api") {
  const apiRank = count("api");
  hangs("api", apiRank);
  if (failing("api", apiRank)) error("error connecting to api.github.com");
  const path = args[1] ?? "";
  const jobs = /actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs/.exec(path);
  if (jobs !== null) {
    const response = state.jobs?.[`${jobs[1]}/${jobs[2]}`];
    if (response === undefined) error("gh: Not Found (HTTP 404)");
    out(response);
  }
  const run = /actions\/runs\/(\d+)$/.exec(path);
  if (run !== null) {
    const found = state.runs.find(({ databaseId }) => databaseId === Number(run[1]));
    if (found === undefined) error("gh: Not Found (HTTP 404)");
    out({ id: found.databaseId, run_attempt: found.attempts, head_sha: found.headSha, event: found.event, head_branch: found.headBranch });
  }
}

error(`fake gh: unknown command ${args.join(" ")}`, 2);
