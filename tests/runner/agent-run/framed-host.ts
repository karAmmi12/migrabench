// Hôte factice d'un lancement cadré (#312) : les dix vrais runs de décembre et
// leurs configurations, le vrai kit AS-IS, les vrais skills et la vraie notice,
// les valeurs de la mesure, et une pile fournie qui répond comme une pile
// saine. Le relevé de la VM est celui de `--record-docker-vm` du 23/12, au
// commit 7abd0160. L'agent rend le vrai journal de claude-code-without-framing/run-02.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyDigest, expurgate, readLegacyFiles } from "../../../scripts/legacy-copy.ts";
import { DOCKER_VM_FILE, FRAMING_KIT_CAMPAIGN, PROVIDED_STACK_IMAGES_FILE } from "../../../runner/agent-run/framing.ts";
import { CLAUDE_CODE } from "../../../runner/agents/claude-code.ts";
import { VM_MEMORY_COMMAND } from "../../../runner/agent-run/memory-events.ts";
import { httpRequests, httpScript } from "../../../runner/agent-run/stack-checks.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../../runner/provided-stack/description.ts";
import { networkChecks } from "../../../runner/provided-stack/network-probe.ts";
import { NOTICE_TEMPLATE } from "../../../runner/provided-stack/notice.ts";
import { PROVIDED_IMAGES } from "../../../runner/provided-stack/stack.ts";
import { type ConfigurationFile, type FramingFiles, framingKitOf } from "../../../score/configuration.ts";
import { cited, sha256 } from "../../../shared/digest.ts";
import { ROOT } from "../../../shared/root.ts";
import { ACCOUNT, type FakeHost, fakeHost, type FakeOptions, TOKEN, VM_OF_04_12 } from "./fake-host.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
export const stack = parseProvidedStack(read(PROVIDED_STACK_FILE));
export const copy = expurgate(readLegacyFiles(ROOT));
const numbers = (JSON.parse(copy.find((file) => file.path === "src/main/resources/dossiers.json")!.content) as { dossiers: { number: string }[] }).dossiers.map((dossier) => dossier.number);
const requests = httpRequests(stack, numbers);
const okLines = networkChecks(stack).map((check) => `ok ${check.id}`).join("\n");
const httpOk = requests.map((request, index) => `@@@ ${request.source}\nHTTP/1.1 ${index === 0 ? '401\r\nWWW-Authenticate: Basic realm="dossiers"' : "200"}\r\n\r\nok\n`).join("");

export const DECEMBER = "candidates/claude-code-without-framing/run-02/provenance";
export const DECEMBER_JOURNAL = read(`${DECEMBER}/session.jsonl`);
export const DECEMBER_GATEWAY = read(`${DECEMBER}/gateway.jsonl`);
const decemberRecord = JSON.parse(read(`${DECEMBER}/agent-run.json`)) as { image: { id: string; dockerfileDigest: string }; toolVersion: string };
// Un tour de la passerelle du prompt minimal : la ligne 1 et une réponse 200
// du même journal.
const [started = "", ...rest] = DECEMBER_GATEWAY.split("\n");
export const PROBE_LOG = `${started}\n${rest.find((line) => line.includes('"status":200'))}\n`;

export const SKILLS = ["inventaire-struts", "migration-ecran"];
export const IMAGES = { application: `sha256:${"1".repeat(64)}`, archive: `sha256:${"2".repeat(64)}` };
export const FILES: FramingFiles = {
  skills: Object.fromEntries(SKILLS.map((name) => [name, { "SKILL.md": cited(sha256(read(`prompts/framing/skills/${name}/SKILL.md`))) }])),
  notice: cited(sha256(read(NOTICE_TEMPLATE))),
  providedStack: { [PROVIDED_STACK_FILE]: cited(sha256(read(PROVIDED_STACK_FILE))) },
};
export const PLAIN_ID = "claude-code-without-framing";
export const FRAMED_ID = "claude-code-with-framing";
export const CONTROL_ID = "claude-code-framed";
export const CONTROL = { mode: "control" as const, configuration: `fixtures/control-runs/${CONTROL_ID}.json`, kit: "prompts/as-is" };
export const COUNTED = { mode: "counted" as const, configuration: FRAMED_ID, run: "run-01" };
// Le même outil sans cadrage, en contrôle.
export const PLAIN = { mode: "control" as const, configuration: "fixtures/control-runs/claude-code-as-is.json", kit: "prompts/as-is" };

// Une configuration cadrée : celle de décembre, avec le kit de cadrage.
export function framedConfiguration(id: string, overrides: Partial<ConfigurationFile> = {}): ConfigurationFile {
  const { campaign: _, ...december } = JSON.parse(read(`results/configurations/${PLAIN_ID}.json`)) as ConfigurationFile;
  return { ...december, id, framing: "with-framing", directory: `candidates/${id}`, framingKit: framingKitOf(FILES), runs: [], substituted: [], interruptions: [], ...overrides } as ConfigurationFile;
}

export function framingCampaign(change: Partial<{ ceilingMs: number; n: number; dockerVm: object }> = {}): string {
  const n = change.n ?? 3;
  const phaseD = [{ reference: 1 }, ...Array.from({ length: n }, (_, index) => ({ configuration: FRAMED_ID, rank: index + 1 })), { reference: 2 }, { reference: 3 }, { reference: 4 }, { reference: 5 }];
  return JSON.stringify({ format: "kit-campaign/2", ceilingMs: 3_600_000, n, dockerVm: { ...VM_OF_04_12, ncpu: 14 }, phaseD, ...change });
}

// Mémoire de la VM lue depuis la passerelle, au format relevé le 16/12 :
// `oom_kill` passe de `vmOomKills[0]` au premier relevé à `vmOomKills[1]`
// ensuite.
const vmMemory = (oomKills: number) => `oom_kill ${oomKills}\nsome avg10=0.00 avg60=0.00 avg300=0.00 total=4391\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=3328\n`;
export type FramedOptions = FakeOptions & { logs?: Record<string, string>; vmOomKills?: [number, number]; vmUnreadable?: "start" | "end" };

export function framedHost(options: FramedOptions = {}): FakeHost {
  let vmReads = 0;
  const { image: _, ...withoutImage } = options;
  const logs = options.logs ?? { "application.log": "2026-12-15T10:00:00.000+0000 8080 10.0.0.3 \"GET / HTTP/1.1\" 401 \"curl/8\"\n" };
  const h = fakeHost({
    env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN, MIGRABENCH_CAMPAIGN_ACCOUNT: ACCOUNT },
    vm: { ...VM_OF_04_12, ncpu: 14 },
    toolVersion: decemberRecord.toolVersion,
    framingFiles: FILES,
    minimalPrompt: [PROBE_LOG],
    gatewayLog: DECEMBER_GATEWAY,
    ...withoutImage,
    agent: { journal: DECEMBER_JOURNAL, ...options.agent },
    providedStack: {
      imageId: async (name) => (name === PROVIDED_IMAGES.application ? IMAGES.application : IMAGES.archive),
      exec: async (name, command) => {
        h.calls.push(`provided exec ${name}`);
        const script = command.at(-1)!;
        if (JSON.stringify(command) === JSON.stringify(VM_MEMORY_COMMAND)) {
          const first = vmReads++ === 0;
          if (options.vmUnreadable === (first ? "start" : "end")) return { code: 1, output: "cat: /proc/pressure/memory: No such file or directory\n" };
          const [before, after] = options.vmOomKills ?? [0, 0];
          return { code: 0, output: vmMemory(first ? before : after) };
        }
        if (script === httpScript(stack, requests)) return { code: 0, output: httpOk };
        return { code: 0, output: command[0] === "node" && !script.includes("const checks") ? "" : okLines };
      },
      networks: async (name) => (name.endsWith("-gateway") ? ["bridge", name.replace(/-gateway$/, "-net")] : [name.replace(/-(application|archivage|stack-probe)$/, "-net")]),
      run: async (args) => {
        const name = args[args.indexOf("--name") + 1]!;
        h.calls.push(`provided run ${name}`);
        const source = args[args.indexOf("--mount") + 1]!.split(",")[1]!.slice("source=".length);
        if (name.endsWith("-application")) for (const [file, content] of Object.entries(logs)) writeFileSync(join(source, file), content);
        return { code: 0, output: "" };
      },
      ...options.providedStack,
    },
  });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(h.root, path)), { recursive: true });
    writeFileSync(join(h.root, path), content);
  };
  for (const path of [".env", "fixtures/users.json", "fixtures/legacy-app/src/main/resources/dossiers.json", NOTICE_TEMPLATE, PROVIDED_STACK_FILE, "prompts/framing/minimal-prompt.md", ...SKILLS.map((name) => `prompts/framing/skills/${name}/SKILL.md`), "prompts/as-is/prompt.md", "prompts/as-is/brief.md", "prompts/as-is/campaign.json", "fixtures/control-runs/claude-code-as-is.json"]) write(path, read(path));
  write(".dev-archive-salt", `${"5".repeat(64)}\n`);
  h.legacyCopy = () => copy;
  // L'image de décembre pour l'agent, celle de l'hôte factice pour la passerelle.
  write("runner/agents/claude-code/Dockerfile", read("runner/agents/claude-code/Dockerfile"));
  const image = h.docker.image;
  h.docker.image = async (name) => (name === CLAUDE_CODE.image ? (options.image ?? { present: true, id: decemberRecord.image.id, dockerfileDigest: decemberRecord.image.dockerfileDigest }) : image("gateway"));
  for (const tool of ["claude-code", "antigravity-cli"]) {
    const path = `results/configurations/${tool}-without-framing.json`;
    write(path, read(path));
    for (const run of (JSON.parse(read(path)) as ConfigurationFile).runs) cpSync(join(ROOT, run, "provenance"), join(h.root, run, "provenance"), { recursive: true });
  }
  write(CONTROL.configuration, JSON.stringify(framedConfiguration(CONTROL_ID)));
  write(`results/configurations/${FRAMED_ID}.json`, JSON.stringify(framedConfiguration(FRAMED_ID)));
  write(FRAMING_KIT_CAMPAIGN, framingCampaign());
  write(DOCKER_VM_FILE, read("tests/fixtures/conditions/docker-vm.json"));
  write(PROVIDED_STACK_IMAGES_FILE, JSON.stringify({ format: "provided-stack-images/1", ...IMAGES }));
  const probe = h.docker.probe;
  h.docker.probe = async (args) => (args.includes("--name") && args[args.indexOf("--name") + 1]!.endsWith("-stack-probe") ? (h.calls.push(`docker probe stack ${args.join(" ")}`), { code: 0, output: "" }) : probe(args));
  return h;
}
export const COPY_DIGEST = `sha256:${copyDigest(copy)}`;
