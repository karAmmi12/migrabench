// `node scripts/probe-relay-antigravity.ts` : sonde d'un tour d'Antigravity
// CLI à travers le relais de la passerelle, avec la vraie clé GEMINI_API_KEY
// (ADR 0013 : la sonde réseau précède le run de contrôle sur Flash Lite).
// Lancée par Karim, jamais par la CI ni par une session d'agent. Jamais un run
// de contrôle ni un run compté. Chaque requête de l'outil compte dans le
// quota quotidien du modèle. Calquée sur scripts/probe-relay.ts, sans ses
// témoins de refus (tunnel, autre modèle), que la passerelle de #256 prouve
// déjà.
//
// Elle lance la commande de l'adaptateur sur la configuration de contrôle
// donnée (par défaut celle de Flash Lite), et doit montrer un 200 servi par
// l'API, l'effort vu par la passerelle et le nom du modèle dans la réponse,
// à relever pour `servedModels` : elle sort en 1 sans requête servie en 200
// à l'effort déclaré. Sorties expurgées sous
// fixtures/agent-probes/antigravity-cli/<modèle>-relay-<heure>/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOCKERFILE_LABEL, prerequisiteProblems } from "../runner/agent-run/plan.ts";
import { realHost } from "../runner/agent-run/real-host.ts";
import { imageDigest } from "../runner/agent-run/run.ts";
import { ANTIGRAVITY_CLI } from "../runner/agents/antigravity-cli.ts";
import { GATEWAY_IMAGE } from "../runner/agents/gateway/gateway.ts";
import type { ConfigurationFile } from "../score/configuration.ts";
import { CONTAINER_HOME, redactLog } from "./redact-log.ts";

const GATEWAY_DIRECTORY = "runner/agents/gateway";
const PROMPT = "Réponds exactement : OK.";
const CEILING_MS = 3 * 60_000;
const CONFIGURATION = process.argv[2] ?? "fixtures/control-runs/antigravity-cli-flash-lite-as-is.json";

async function main(): Promise<number> {
  const host = realHost();
  const configuration = JSON.parse(readFileSync(join(host.root, CONFIGURATION), "utf8")) as ConfigurationFile;
  const command = ANTIGRAVITY_CLI.command(PROMPT, configuration);
  const dockerfileDigest = imageDigest(host.root, ANTIGRAVITY_CLI.dockerfileDir);
  const image = await host.docker.image(ANTIGRAVITY_CLI.image);
  const problems = prerequisiteProblems(ANTIGRAVITY_CLI, configuration, { env: host.env, image, dockerfileDigest });
  const dirty = host.repo.dirty();
  if (dirty.length > 0) problems.push(`The tree is modified, commit first:\n${dirty.join("\n")}`);
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    return 1;
  }
  const commit = host.repo.head();
  const lock = host.lock.acquire();
  if (!lock.ok) {
    console.error(`The bench lock is held: ${lock.message}`);
    return 1;
  }
  const stamp = host.now().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const name = `antigravity-relay-probe-${stamp.toLowerCase()}`;
  const gateway = `${name}-gateway`;
  const network = `${name}-net`;
  try {
    await host.docker.build(GATEWAY_IMAGE, GATEWAY_DIRECTORY, { [DOCKERFILE_LABEL]: imageDigest(host.root, GATEWAY_DIRECTORY) });
    const gatewayImage = await host.docker.image(GATEWAY_IMAGE);
    const relay = ANTIGRAVITY_CLI.network?.(configuration, "");
    if (relay === undefined) throw new Error("The Antigravity adapter gives no network");
    const workDir = host.temp("antigravity-relay-probe-work-");
    const journalDir = host.temp("antigravity-relay-probe-journal-");
    const args = ["run", "--name", `${name}-agent`, "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--network", network, ...Object.entries(relay.env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), "--mount", `type=bind,source=${workDir},target=/work`, ANTIGRAVITY_CLI.image, ...command];
    await host.docker.startGateway(gateway, network, relay.rules);
    const journalPath = join(journalDir, "session.jsonl");
    const stderrPath = join(journalDir, "tool.log");
    const startedAt = host.now().toISOString();
    const exit = await host.docker.runAgent({ args, container: `${name}-agent`, workDir, journalPath, stderrPath, ceilingMs: CEILING_MS, abort: new AbortController().signal });
    const endedAt = host.now().toISOString();
    await host.docker.remove(`${name}-agent`);
    const log = (await host.docker.gatewayLog(gateway)) ?? "";

    const key = host.env["GEMINI_API_KEY"] as string;
    const replacements = [{ label: "<API_KEY>", value: key }, { label: "<HOME>", value: host.machine.home }, { label: "<USER>", value: host.machine.user }, { label: "<HOST>", value: host.machine.host }, { label: "<WORKDIR>", value: workDir }, { label: "<CONTAINER_HOME>", value: CONTAINER_HOME }];
    const facts = { commit, configuration: CONFIGURATION, prompt: PROMPT, command, image: { agent: image?.id, gateway: gatewayImage?.id }, startedAt, endedAt, exitCode: exit.exitCode, stoppedAtCeiling: exit.stoppedAtCeiling };
    const files = { "session.jsonl": readFileSync(journalPath, "utf8"), "tool.log": readFileSync(stderrPath, "utf8"), "gateway.jsonl": log, "facts.json": `${JSON.stringify(facts, null, 2)}\n` };
    const redacted = Object.entries(files).map(([file, text]) => [file, redactLog(text, replacements).text] as const);
    for (const [file, text] of redacted) if (key.length > 0 && text.includes(key)) throw new Error(`<API_KEY> is still in ${file}: nothing is written`);
    const out = join("fixtures/agent-probes/antigravity-cli", `${configuration.model}-relay-${stamp}`);
    mkdirSync(join(host.root, out), { recursive: true });
    for (const [file, text] of redacted) writeFileSync(join(host.root, out, file), text);

    console.log(`agent exit ${exit.exitCode}; outputs in ${out}`);
    const requests = log.split("\n").filter((text) => text.trim() !== "").map((line) => JSON.parse(line) as Record<string, unknown>).filter((entry) => entry["kind"] === "request");
    for (const { at: _, usage: __, ...shown } of requests) console.log(JSON.stringify(shown));
    // Ce que la sonde doit montrer (ADR 0013) : une requête servie en 200, à
    // l'effort déclaré ; le nom servi est à relever pour `servedModels`.
    const served = requests.filter((entry) => entry["status"] === 200 && entry["effort"] === configuration.effort);
    console.log(served.length === 0 ? `No request served with status 200 at effort ${configuration.effort}` : `Served with status 200 at effort ${configuration.effort}, model named ${[...new Set(served.map((entry) => String(entry["served"])))].join(", ")}`);
    const result = files["session.jsonl"].split("\n").find((text) => text.includes('"event":"result"'));
    if (result !== undefined) console.log(redactLog(result, replacements).text.slice(0, 600));
    return exit.exitCode === 0 && served.length > 0 ? 0 : 1;
  } finally {
    await host.docker.removeGateway(gateway, network);
    lock.release();
  }
}

process.exitCode = await main();
