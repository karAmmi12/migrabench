// `node fixtures/agent-probes/skill-loading/rehearsal/rehearse.mjs <sortie>` :
// la répétition hors réseau du protocole, sans modèle ni vraie clé. Commandes
// des adaptateurs, images des dix runs, `--network none`, faux modèle stub.mjs.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ANTIGRAVITY_CLI } from "../../../../runner/agents/antigravity-cli.ts";
import { CLAUDE_CODE } from "../../../../runner/agents/claude-code.ts";

const here = import.meta.dirname;
const out = resolve(process.argv[2]);
const prompt = readFileSync(join(here, "../prompt.md"), "utf8");
const local = { HTTP_PROXY: "http://127.0.0.1:9001", HTTPS_PROXY: "http://127.0.0.1:9001", NO_PROXY: "127.0.0.1" };
const TOOLS = [
  [CLAUDE_CODE, ".claude", { ...local, ANTHROPIC_BASE_URL: "http://127.0.0.1:9000", CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-placeholder" }],
  [ANTIGRAVITY_CLI, ".agents", { ...local, GOOGLE_GEMINI_BASE_URL: "http://127.0.0.1:9000", GEMINI_API_KEY: "placeholder-api-key" }],
];
for (const [adapter, folder, env] of TOOLS) {
  const configuration = JSON.parse(readFileSync(`results/configurations/${adapter.tool}-without-framing.json`, "utf8"));
  const image = JSON.parse(readFileSync(`${configuration.runs[0]}/provenance/agent-run.json`, "utf8")).image.id;
  for (const scenario of ["load", "ignore", "explore"]) {
    const work = mkdtempSync("/tmp/skill-rehearsal-");
    const dir = join(out, adapter.tool, scenario);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const skill = join(work, folder, "skills/carnet-atelier");
    mkdirSync(skill, { recursive: true });
    cpSync(join(here, "../skill/SKILL.md"), join(skill, "SKILL.md"));
    const run = spawnSync("docker", ["run", "--rm", "--network", "none", "--hostname", "workstation", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", ...Object.entries({ ...env, SCENARIO: scenario }).flatMap(([name, value]) => ["-e", `${name}=${value}`]), "--mount", `type=bind,source=${work},target=/work`, "--mount", `type=bind,source=${here},target=/probe,readonly`, "--mount", `type=bind,source=${dir},target=/probe-out`, image, "sh", "-c", 'node /probe/stub.mjs >/dev/null 2>&1 & sleep 1; exec timeout 120 "$@"', "sh", ...adapter.command(prompt, configuration)], { encoding: "utf8", maxBuffer: 1 << 28 });
    writeFileSync(join(dir, "session.jsonl"), run.stdout);
    writeFileSync(join(dir, "stderr.txt"), run.stderr);
    console.log(adapter.tool, scenario, `exit=${run.status}`);
    rmSync(work, { recursive: true, force: true });
  }
}
