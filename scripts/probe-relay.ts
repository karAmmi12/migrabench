// `node scripts/probe-relay.ts` : sonde d'un tour de Claude Code à travers le
// relais de la passerelle, avec le vrai jeton d'abonnement (#256, revue de
// conception validée par Karim le 04/12, point E2). Lancée par Karim, jamais
// par la CI ni par une session d'agent. Jamais un run de contrôle ni un run
// compté.
//
// Elle construit l'image de la passerelle, ouvre un réseau interne, essaie
// sans quota ce qui doit être refusé, puis lance un tour de l'agent. Les
// sorties, expurgées, vont sous fixtures/agent-probes/claude-code-relay/
// <heure>/. Variables du shell : `CLAUDE_CODE_OAUTH_TOKEN` (`claude
// setup-token`) et `MIGRABENCH_CAMPAIGN_ACCOUNT`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CAMPAIGN_ACCOUNT_VARIABLE, DOCKERFILE_LABEL, prerequisiteProblems } from "../runner/agent-run/plan.ts";
import { realHost } from "../runner/agent-run/real-host.ts";
import { imageDigest } from "../runner/agent-run/run.ts";
import { CLAUDE_CODE, relayNetwork } from "../runner/agents/claude-code.ts";
import { GATEWAY_IMAGE } from "../runner/agents/gateway/gateway.ts";
import type { ConfigurationFile } from "../score/configuration.ts";
import { CONTAINER_HOME, redactLog, sessionIdsOf } from "./redact-log.ts";

const GATEWAY_DIRECTORY = "runner/agents/gateway";
const PROMPT = "Lance la commande `echo relay`, puis réponds exactement : OK.";
const CEILING_MS = 5 * 60_000;
// Ce qui doit être refusé, essayé sans quota : un tunnel vers l'API du modèle
// et un modèle hors de la déclaration.
const REFUSED = `
status=0
code=$(curl -s -o /dev/null -w '%{http_connect}' --max-time 10 -x http://gateway:8080 https://api.anthropic.com/)
if [ "$code" = "403" ]; then echo "ok the gateway refuses a tunnel to api.anthropic.com"; else echo "FAIL tunnel to api.anthropic.com: $code"; status=1; fi
code=$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'content-type: application/json' -d '{"model":"claude-opus-5-5","max_tokens":1,"messages":[]}' http://gateway:8080/v1/messages)
if [ "$code" = "403" ]; then echo "ok the gateway refuses another model"; else echo "FAIL another model: $code"; status=1; fi
exit $status
`;

const configuration = {
  id: "claude-code-relay-probe",
  tool: CLAUDE_CODE.tool,
  model: "claude-sonnet-5-5",
  annexModels: [],
  effort: "high",
  access: { mode: "subscription", offer: "abonnement, compte de campagne" },
} as unknown as ConfigurationFile;

async function main(): Promise<number> {
  const host = realHost();
  const dockerfileDigest = imageDigest(host.root, CLAUDE_CODE.dockerfileDir);
  const image = await host.docker.image(CLAUDE_CODE.image);
  const problems = prerequisiteProblems(CLAUDE_CODE, configuration, { env: host.env, image, dockerfileDigest });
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
  const name = `relay-probe-${stamp.toLowerCase()}`;
  const gateway = `${name}-gateway`;
  const network = `${name}-net`;
  try {
    await host.docker.build(GATEWAY_IMAGE, GATEWAY_DIRECTORY, { [DOCKERFILE_LABEL]: imageDigest(host.root, GATEWAY_DIRECTORY) });
    const gatewayImage = await host.docker.image(GATEWAY_IMAGE);
    const { rules, env } = relayNetwork(configuration);
    const workDir = host.temp("relay-probe-work-");
    const journalDir = host.temp("relay-probe-journal-");
    const container = (suffix: string) => ["run", "--name", `${name}-${suffix}`, "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--network", network, ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]), "--mount", `type=bind,source=${workDir},target=/work`];
    await host.docker.startGateway(gateway, network, rules);
    const refused = await host.docker.probe([...container("refused"), "--rm", CLAUDE_CODE.image, "sh", "-c", REFUSED]);
    console.log(refused.output.trim());
    if (refused.code !== 0) return 1;
    // Une passerelle neuve : son journal ne porte que le tour de l'agent.
    await host.docker.removeGateway(gateway, network);
    await host.docker.startGateway(gateway, network, rules);
    const journalPath = join(journalDir, "session.jsonl");
    const stderrPath = join(journalDir, "stderr.txt");
    const startedAt = host.now().toISOString();
    const exit = await host.docker.runAgent({ args: [...container("agent"), CLAUDE_CODE.image, ...CLAUDE_CODE.command(PROMPT, configuration)], container: `${name}-agent`, workDir, journalPath, stderrPath, ceilingMs: CEILING_MS, abort: new AbortController().signal });
    const endedAt = host.now().toISOString();
    await host.docker.remove(`${name}-agent`);
    const log = (await host.docker.gatewayLog(gateway)) ?? "";

    const journal = readFileSync(journalPath, "utf8");
    const secrets = [
      { label: "<OAUTH_TOKEN>", value: host.env["CLAUDE_CODE_OAUTH_TOKEN"] as string },
      { label: "<CAMPAIGN_ACCOUNT>", value: host.env[CAMPAIGN_ACCOUNT_VARIABLE] as string },
    ];
    const replacements = [...secrets, { label: "<HOME>", value: host.machine.home }, { label: "<USER>", value: host.machine.user }, { label: "<HOST>", value: host.machine.host }, { label: "<WORKDIR>", value: workDir }, ...sessionIdsOf(journal).map((value) => ({ label: "<SESSION_ID>", value })), { label: "<CONTAINER_HOME>", value: CONTAINER_HOME }];
    const facts = { commit, prompt: PROMPT, command: CLAUDE_CODE.command(PROMPT, configuration), image: { agent: image.id, gateway: gatewayImage.id }, startedAt, endedAt, exitCode: exit.exitCode, stoppedAtCeiling: exit.stoppedAtCeiling, refusals: refused.output.trim().split("\n") };
    const files = { "session.jsonl": journal, "stderr.txt": readFileSync(stderrPath, "utf8"), "gateway.jsonl": log, "facts.json": `${JSON.stringify(facts, null, 2)}\n` };
    const redacted = Object.entries(files).map(([file, text]) => [file, redactLog(text, replacements).text] as const);
    for (const [file, text] of redacted) for (const { label, value } of secrets) if (text.includes(value)) throw new Error(`${label} is still in ${file}: nothing is written`);
    const out = join("fixtures/agent-probes/claude-code-relay", stamp);
    mkdirSync(join(host.root, out), { recursive: true });
    for (const [file, text] of redacted) writeFileSync(join(host.root, out, file), text);

    console.log(`\nagent exit ${exit.exitCode}; outputs in ${out}`);
    for (const line of log.split("\n").filter((text) => text.trim() !== "")) {
      const entry = JSON.parse(line) as Record<string, unknown>;
      if (entry["kind"] === "started") continue;
      const { at: _, usage: __, ...shown } = entry;
      console.log(JSON.stringify(shown));
    }
    return exit.exitCode === 0 ? 0 : 1;
  } finally {
    await host.docker.removeGateway(gateway, network);
    lock.release();
  }
}

process.exitCode = await main();
