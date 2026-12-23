// `node scripts/write-skills.ts [--check]` : une tentative de l'agent auteur
// des deux skills du kit de cadrage (#313, spec 07, « L'écriture des skills » ;
// revue de conception de #313, validée par Karim le 21/12). Lancé par Karim,
// jamais par la CI ni par une session d'agent : il consomme le compte de
// campagne. `--check` contrôle les conditions et ne lance rien.
//
// L'agent est Claude Code, dans les conditions des cinq runs sans cadrage lues
// dans leurs relevés : image, version, limites, plafond, règles de la
// passerelle. Son /work est vide ; il ne reçoit que la consigne, par `-p`. Une
// sonde d'isolement passe avant chaque tentative.
//
// Trois tentatives au plus, avec la même consigne et le même contrôle à l'octet
// près. Toute session où le modèle a répondu compte, même coupée. La première
// recevable est copiée telle quelle sous prompts/framing/skills/. Ce qui n'est
// pas une tentative (sonde en échec, modèle muet) est versionné à part.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Host } from "../runner/agent-run/host.ts";
import { GATEWAY_ISOLATION_SCRIPT } from "../runner/agent-run/isolation.ts";
import { classify } from "../runner/agent-run/outcome.ts";
import { completeJournal, copyDelivery } from "../runner/agent-run/output.ts";
import { sleptBetween } from "../runner/agent-run/plan.ts";
import { realHost } from "../runner/agent-run/real-host.ts";
import { CONFIGURATIONS } from "../runner/agent-run/run.ts";
import { CLAUDE_CODE } from "../runner/agents/claude-code.ts";
import type { ConfigurationFile } from "../score/configuration.ts";
import { FRAMING_SKILLS } from "../score/configuration-git.ts";
import { jsonLines } from "../score/cost.ts";
import { generates } from "../score/model-routes.ts";
import { GATEWAY_FILE } from "../score/session-models.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { containerArgs, runConditions, secretsOf } from "./probe-skill-loading.ts";
import { CONTAINER_HOME, redactLog, sessionIdsOf } from "./redact-log.ts";
import { admissibility, type Refusal } from "./skill-admissibility.ts";

const AUTHOR = "fixtures/skill-author";
export const BRIEF = `${AUTHOR}/consigne.md`;
export const ATTEMPTS = `${AUTHOR}/attempts`;
export const NOT_ATTEMPTS = `${AUTHOR}/not-attempts`;
export const CONTROL_FILES = ["scripts/skill-admissibility.ts", `${AUTHOR}/container-commands.txt`] as const;
// Les noms que la consigne impose.
export const SKILL_NAMES = ["inventaire-struts", "migration-ecran"] as const;
const REFERENCE = `${CONFIGURATIONS}/claude-code-without-framing.json`;
const MAX_ATTEMPTS = 3;
const LAUNCH_FILE = "launch.json";
const RECORD_FILE = "record.json";
// Ce que l'agent laisse dans /work, tel quel.
const WORK = "work";
const PROGRESS_MS = 60_000;
// Un seul nom : les restes d'un lancement tué sont retirés au suivant.
const CONTAINER = "skill-author";
const GATEWAY = `${CONTAINER}-gateway`;
const NETWORK = `${CONTAINER}-net`;

// La sonde des runs, pour un /work vide. Son argument $6 ne le permet pas :
// vide, il reprend le contenu attendu d'un run.
const RUN_WORK = '[ "$files" = "$expected" ]';
export const AUTHOR_ISOLATION_SCRIPT = GATEWAY_ISOLATION_SCRIPT.replace(RUN_WORK, '[ -z "$files" ]');
if (AUTHOR_ISOLATION_SCRIPT === GATEWAY_ISOLATION_SCRIPT) throw new Error("The isolation probe of the runs no longer checks /work as expected");

// - admissible, refused : jugés par le contrôle de recevabilité ;
// - not-evaluable : session coupée, en erreur ou servie par un autre modèle ;
// - undecided : les skills ne se versionnent pas tels qu'écrits, Karim décide ;
// - never-answered, not-isolated : pas une tentative.
export type Verdict = "admissible" | "refused" | "not-evaluable" | "undecided" | "never-answered" | "not-isolated";
export type WriteResult =
  | { status: "refused"; problems: string[] }
  | { status: "checked"; attempt: number }
  | { status: "done"; verdict: Verdict; refusals: Refusal[]; out: string; commit: string };

interface Digests {
  brief: string;
  control: Record<string, string>;
}

const readText = (host: Host, path: string) => readFileSync(join(host.root, path), "utf8");
const digest = (text: string) => cited(sha256(text));

function attemptsOf(host: Host): { name: string; digests: Digests; verdict: Verdict }[] {
  const root = join(host.root, ATTEMPTS);
  if (!existsSync(root)) return [];
  return readdirSync(root).toSorted().map((name) => {
    const { brief, control } = JSON.parse(readText(host, `${ATTEMPTS}/${name}/${LAUNCH_FILE}`)) as Digests;
    const record = `${ATTEMPTS}/${name}/${RECORD_FILE}`;
    // Un lancement tué avant son relevé compte, par prudence.
    const verdict = existsSync(join(host.root, record)) ? (JSON.parse(readText(host, record)) as { verdict: Verdict }).verdict : "not-evaluable";
    return { name, digests: { brief, control }, verdict };
  });
}

function historyProblems(host: Host, attempts: ReturnType<typeof attemptsOf>, digests: Digests): string[] {
  const problems: string[] = [];
  for (const { name, verdict } of attempts) {
    if (verdict === "admissible") problems.push(`Attempt ${name} is admissible: it is kept, nothing else is launched`);
    if (verdict === "undecided") problems.push(`Attempt ${name} is undecided: Karim decides first`);
  }
  if (attempts.length >= MAX_ATTEMPTS) problems.push("The three attempts are taken: the question goes back to Karim");
  const [first] = attempts;
  if (first !== undefined) {
    if (first.digests.brief !== digests.brief) problems.push(`${BRIEF} is not the one of attempt ${first.name}`);
    for (const file of CONTROL_FILES) if (first.digests.control[file] !== digests.control[file]) problems.push(`${file} is not the one of attempt ${first.name}: Karim decides, then every attempt is judged again`);
  }
  if (problems.length === 0 && existsSync(join(host.root, FRAMING_SKILLS))) problems.push(`${FRAMING_SKILLS} exists, without an admissible attempt`);
  return problems;
}

export async function writeSkills(host: Host, { checkOnly = false } = {}): Promise<WriteResult> {
  const adapter = CLAUDE_CODE;
  const configuration = JSON.parse(readText(host, REFERENCE)) as ConfigurationFile;
  const brief = readText(host, BRIEF);
  const digests: Digests = { brief: digest(brief), control: Object.fromEntries(CONTROL_FILES.map((file) => [file, digest(readText(host, file))])) };
  const attempts = attemptsOf(host);
  const { problems: conditionProblems, conditions, network, gatewayImage } = await runConditions(host, adapter, configuration);
  const problems = [...historyProblems(host, attempts, digests), ...conditionProblems];
  if (problems.length > 0 || conditions === undefined) return { status: "refused", problems };
  const attempt = attempts.length + 1;
  if (checkOnly) return { status: "checked", attempt };

  const lock = host.lock.acquire();
  if (!lock.ok) return { status: "refused", problems: [`The bench lock is held: ${lock.message}`] };
  const abort = new AbortController();
  let interruption: NodeJS.Signals | undefined;
  const stopListening = host.signals.listen((signal) => {
    interruption ??= signal;
    abort.abort();
  });
  const awake = host.machine.keepAwake();
  try {
    const workDir = realpathSync(host.temp("agent-run-work-"));
    const journalDir = realpathSync(host.temp("agent-run-journal-"));
    const secrets = secretsOf(host, adapter, configuration);
    const personal = [...secrets, { label: "<HOME>", value: host.machine.home }, { label: "<USER>", value: host.machine.user }, { label: "<HOST>", value: host.machine.host }, { label: "<WORKDIR>", value: workDir }];
    const write = (dir: string, files: Readonly<Record<string, string>>) => {
      for (const [file, text] of Object.entries(files)) for (const { label, value } of secrets) if (text.includes(value)) throw new Error(`${label} is still in ${file}: nothing is written`);
      mkdirSync(join(host.root, dir), { recursive: true });
      for (const [file, text] of Object.entries(files)) writeFileSync(join(host.root, dir, file), text);
    };
    const facts = { ...digests, benchCommit: host.repo.head(), tool: adapter.tool, model: configuration.model, effort: configuration.effort, access: configuration.access, ...conditions, gatewayImage };
    const apart = (at: Date) => `${NOT_ATTEMPTS}/${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
    const restartGateway = async () => {
      await host.docker.removeGateway(GATEWAY, NETWORK);
      await host.docker.startGateway(GATEWAY, NETWORK, network.rules);
    };
    const args = (container: string) => containerArgs({ container, workDir, networkName: NETWORK, network, conditions });

    host.print("write-skills: isolation probe");
    await host.docker.remove(CONTAINER);
    await restartGateway();
    const upstream = network.rules.relay?.upstream;
    if (upstream === undefined) throw new Error(`${adapter.name} has no relay`);
    const probe = await host.docker.probe([...args(`${CONTAINER}-isolation`), "--rm", conditions.image.id, "sh", "-c", AUTHOR_ISOLATION_SCRIPT, "isolation", host.root, host.machine.home, host.machine.user, "", new URL(upstream).host]);
    const isolation = redactLog(probe.output, personal).text;
    if (probe.code !== 0) {
      const at = host.now();
      const out = apart(at);
      write(out, { "isolation.txt": isolation, [RECORD_FILE]: json({ verdict: "not-isolated", at: at.toISOString(), ...facts }) });
      return { status: "done", verdict: "not-isolated", refusals: [], out, commit: host.repo.commit([out], "test(skill-author): isolation probe that failed, no agent launched (#313)") };
    }
    // Une passerelle neuve : le journal de l'agent ne porte pas la sonde.
    await restartGateway();
    if (interruption !== undefined) return { status: "refused", problems: [`Interrupted by ${interruption} before any launch`] };

    let out = `${ATTEMPTS}/${attempt}`;
    const startedAt = host.now();
    write(out, { [LAUNCH_FILE]: json({ startedAt: startedAt.toISOString(), ...digests }) });
    const journalPath = join(journalDir, adapter.journalName);
    const stderrPath = join(journalDir, "stderr.txt");
    host.print(`write-skills: attempt ${attempt} started, journal in ${journalPath}`);
    const progress = setInterval(() => host.print(`write-skills: attempt ${attempt}, ${Math.round((host.now().getTime() - startedAt.getTime()) / 60_000)} min`), PROGRESS_MS);
    let exit;
    try {
      exit = await host.docker.runAgent({ args: [...args(CONTAINER), conditions.image.id, ...adapter.command(brief, configuration)], container: CONTAINER, workDir, journalPath, stderrPath, ceilingMs: conditions.ceilingMs, abort: abort.signal });
    } finally {
      clearInterval(progress);
    }
    // Un signal reçu après la fin de l'agent ne coupe plus rien.
    const signal = interruption;
    const endedAt = host.now();
    const slept = sleptBetween(host.machine.pmsetLog(), startedAt, endedAt);
    const gatewayLog = await host.docker.gatewayLog(GATEWAY).catch(() => undefined);
    const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
    const { text: journal, droppedLastLine } = completeJournal(read(journalPath));
    const outcome = classify(adapter, configuration, {
      journal,
      exitCode: exit.exitCode,
      stoppedAtCeiling: exit.stoppedAtCeiling,
      oomKilled: exit.oomKilled,
      slept,
      ...(signal === undefined ? {} : { interruption: signal }),
      ...(exit.dockerFailure === undefined ? {} : { benchFailure: { reason: "docker-unresponsive" as const, detail: exit.dockerFailure } }),
      ...(gatewayLog === undefined ? {} : { gateway: gatewayLog }),
    });

    const cut = signal !== undefined || slept || exit.stoppedAtCeiling || exit.oomKilled || exit.dockerFailure !== undefined;
    const answered = modelAnswered(gatewayLog) || (cut && adapter.readSession(journal).started);
    const complete = !cut && exit.exitCode === 0 && outcome.kind === "run" && outcome.stoppedBy === undefined && succeeded(journal);
    if (!answered) {
      const moved = apart(startedAt);
      mkdirSync(join(host.root, NOT_ATTEMPTS), { recursive: true });
      renameSync(join(host.root, out), join(host.root, moved));
      out = moved;
    }

    const delivery = copyDelivery({ work: workDir, delivery: ".", dest: join(host.root, out, WORK), secrets: personal });
    const files = filesOf(join(host.root, out, WORK));
    const altered = SKILL_NAMES.flatMap((name) => [...delivery.removed, ...delivery.redactions.map(({ file }) => file), ...files.links].filter((path) => path.startsWith(`skills/${name}/`)));
    const refusals = answered && complete ? admissibility(files.texts, SKILL_NAMES) : [];
    const verdict: Verdict = !answered ? "never-answered" : !complete ? "not-evaluable" : altered.length > 0 ? "undecided" : refusals.length > 0 ? "refused" : "admissible";

    const replacements = [...personal, ...sessionIdsOf(journal).map((value) => ({ label: "<SESSION_ID>", value })), { label: "<CONTAINER_HOME>", value: CONTAINER_HOME }];
    const logs = Object.fromEntries(Object.entries({ [adapter.journalName]: journal, "stderr.txt": read(stderrPath), [GATEWAY_FILE]: gatewayLog ?? "" }).map(([file, text]) => [file, redactLog(text, replacements).text]));
    const record = {
      verdict,
      refusals,
      ...(altered.length === 0 ? {} : { altered }),
      outcome,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      exitCode: exit.exitCode,
      stoppedAtCeiling: exit.stoppedAtCeiling,
      oomKilled: exit.oomKilled,
      droppedLastLine,
      ...facts,
      delivery,
      digests: Object.fromEntries([...Object.entries(logs), ...Object.entries(files.texts).map(([file, text]) => [`${WORK}/${file}`, text] as const)].map(([file, text]) => [file, digest(text)])),
    };
    write(out, { ...logs, "isolation.txt": isolation, [RECORD_FILE]: json(record) });
    const paths = [out];
    if (verdict === "admissible") {
      for (const name of SKILL_NAMES) cpSync(join(host.root, out, WORK, "skills", name), join(host.root, FRAMING_SKILLS, name), { recursive: true });
      paths.push(FRAMING_SKILLS);
    }
    const commit = host.repo.commit(paths, `test(skill-author): raw output of ${answered ? `attempt ${attempt}` : "a launch without an answer"}, ${verdict} (#313)`);
    return { status: "done", verdict, refusals, out, commit };
  } finally {
    await host.docker.remove(CONTAINER);
    await host.docker.removeGateway(GATEWAY, NETWORK);
    awake();
    stopListening();
    lock.release();
  }
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// Le modèle a répondu : une requête rendue en 200, entière ou non. Un journal
// de passerelle illisible ne prouve pas le contraire : la tentative compte.
function modelAnswered(gatewayLog: string | undefined): boolean {
  const lines = gatewayLog === undefined ? undefined : jsonLines(gatewayLog);
  return lines === undefined || lines.some((line) => line["kind"] === "request" && line["allowed"] === true && line["status"] === 200 && generates(line["path"]));
}

// La session est allée au bout : sa dernière ligne `result` n'est pas en erreur.
function succeeded(journal: string): boolean {
  return jsonLines(journal)?.filter((line) => line["type"] === "result").at(-1)?.["is_error"] === false;
}

// Les fichiers d'un dossier, par chemin relatif ; un lien n'est jamais suivi.
export function filesOf(root: string): { texts: Record<string, string>; links: string[] } {
  const entries = readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => ({ entry, path: relative(root, join(entry.parentPath, entry.name)) }));
  return {
    texts: Object.fromEntries(entries.filter(({ entry }) => entry.isFile()).map(({ path }) => [path, readFileSync(join(root, path), "utf8")])),
    links: entries.filter(({ entry }) => entry.isSymbolicLink()).map(({ path }) => path),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = process.argv.slice(2);
  if (options.some((option) => option !== "--check")) {
    console.error("Usage: node scripts/write-skills.ts [--check]");
    process.exit(1);
  }
  const result = await writeSkills(realHost(), { checkOnly: options.includes("--check") });
  if (result.status === "refused") console.error(`Refused, no agent was launched:\n${result.problems.join("\n")}`);
  else if (result.status === "checked") console.log(`Every condition holds, nothing was launched: the next launch is attempt ${result.attempt} of ${MAX_ATTEMPTS}`);
  else {
    console.log(`${result.verdict}: outputs in ${result.out}, committed ${result.commit}`);
    for (const { motive, file, detail } of result.refusals) console.log(`  motive ${motive}, ${file}: ${detail}`);
  }
  process.exitCode = result.status === "refused" || (result.status === "done" && result.verdict !== "admissible") ? 1 : 0;
}
