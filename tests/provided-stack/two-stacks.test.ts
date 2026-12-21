// Les deux piles démarrées ensemble, sur la vraie pile (#311, spec 07,
// « Séparation, garantie et vérifiée » ; arbitrages de Karim du 15/12, cas 4,
// 8 et 15). Pendant un run, la pile de mesure est arrêtée et son silence ne
// prouve rien : ici, elle tourne. Ce test vérifie :
// - qu'aucune pile ne joint l'autre, dans les deux sens, par nom et par
//   chaque adresse IP de chaque conteneur ; témoins positifs : la position de
//   l'agent joint la pile fournie, le navigateur de la mesure joint son
//   legacy, et un réseau commun ajouté à la main se voit ;
// - les contrôles d'agent-run avant l'agent (réseaux, sonde réseau, valeurs),
//   avec les valeurs de la mesure posées dans le shell qui démarre la pile ;
// - qu'une remise prend la date figée de la pile ;
// - le journal d'accès sur 8080, 8081 et 8090, et la « pile perdue » ;
// - le réseau `--internal` du run, avec un témoin sans lui, et --recover
//   d'un lancement tué avant son état (relecture Gemini de #330).
//
// Lent (deux piles, une passerelle) : il ne tourne qu'avec
// MIGRABENCH_PROVIDED_STACK_TESTS=1, posé par le workflow de la pile fournie
// (filtre de chemins) et dans la PR de G2. Images construites avant :
// `npm run migrabench -- agent-run --build-provided-stack`.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchContainers, launchNetworks, providedStackDocker, removeNetwork, startGateway } from "../../runner/agent-run/real-host.ts";
import { recoverRun } from "../../runner/agent-run/run.ts";
import { imageDigest, GATEWAY_DIRECTORY } from "../../runner/agent-run/run.ts";
import { checkStack } from "../../runner/agent-run/stack-checks.ts";
import { readMeasureValues } from "../../runner/agent-run/value-probe.ts";
import { DOCKERFILE_LABEL } from "../../runner/agent-run/plan.ts";
import { GATEWAY_IMAGE } from "../../runner/agents/gateway/gateway.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { curlScript, networkChecks, readProbe } from "../../runner/provided-stack/network-probe.ts";
import { fakeHost } from "../runner/agent-run/fake-host.ts";
import { leftovers, prepareLogDir, PROVIDED_IMAGES, removeStack, stackLost, startStack } from "../../runner/provided-stack/stack.ts";
import { expurgate, readLegacyFiles } from "../../scripts/legacy-copy.ts";
import { ROOT } from "../../shared/root.ts";

const ENABLED = process.env["MIGRABENCH_PROVIDED_STACK_TESTS"] === "1";
const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const PREFIX = `two-stacks-${process.pid}`;
const NETWORK = `${PREFIX}-net`;
const GATEWAY = `${PREFIX}-gateway`;
const AGENT = `${PREFIX}-stack-probe`;
const APPLICATION = `${PREFIX}-${stack.services.application}`;
const ARCHIVE = `${PREFIX}-${stack.services.archive}`;

function docker(...args: string[]): { code: number; stdout: string } {
  const result = spawnSync("docker", args, { cwd: ROOT, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
  return { code: result.status ?? -1, stdout: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

// Conteneurs de la pile de mesure, par service de docker-compose.yml.
function measureContainers(): Record<string, { name: string; ips: string[] }> {
  const ids = docker("compose", "ps", "--quiet").stdout.split("\n").filter((id) => id !== "");
  const found: Record<string, { name: string; ips: string[] }> = {};
  for (const id of ids) {
    const info = JSON.parse(docker("inspect", id, "--format", "{{json .}}").stdout) as { Name: string; Config: { Labels: Record<string, string> }; NetworkSettings: { Networks: Record<string, { IPAddress: string }> } };
    found[info.Config.Labels["com.docker.compose.service"]!] = { name: info.Name.slice(1), ips: Object.values(info.NetworkSettings.Networks).map((network) => network.IPAddress).filter((ip) => ip !== "") };
  }
  return found;
}

function ipsOf(container: string): string[] {
  const networks = JSON.parse(docker("inspect", container, "--format", "{{json .NetworkSettings.Networks}}").stdout) as Record<string, { IPAddress: string }>;
  return Object.values(networks).map((network) => network.IPAddress).filter((ip) => ip !== "");
}

// Code HTTP de chaque URL depuis un conteneur ; 0 : rien n'a répondu.
function reach(container: string, tool: "curl" | "node", urls: readonly string[]): Record<string, number> {
  const output =
    tool === "curl"
      ? docker("exec", container, "sh", "-c", urls.map((url) => `echo "${url} $(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 3 '${url}')"`).join("\n")).stdout
      : docker("exec", container, "node", "-e", `(async () => { for (const url of ${JSON.stringify(urls)}) { const code = await fetch(url, { signal: AbortSignal.timeout(3000) }).then((r) => r.status, () => 0); console.log(url + " " + code); } })()`).stdout;
  const codes: Record<string, number> = {};
  for (const line of output.split("\n")) {
    const [url, code] = line.trim().split(" ");
    if (url !== undefined && code !== undefined && urls.includes(url)) codes[url] = Number(code === "000" ? 0 : code);
  }
  expect(Object.keys(codes).sort(), `every URL got a result from ${container}`).toEqual([...urls].sort());
  return codes;
}
const answered = (codes: Record<string, number>) => Object.entries(codes).filter(([, code]) => code !== 0).map(([url]) => url);

const MEASURE_PORTS: Record<string, number[]> = { legacy: [8080, 8081], archive: [8090], browser: [3000] };
const MEASURE_NAMES = ["http://legacy:8080/", "http://legacy:8081/", "http://legacy-internal-api:8081/", "http://archive:8090/", "http://browser:3000/"];

describe.skipIf(!ENABLED)("the provided stack and the measure stack, started together", () => {
  let measure: Record<string, { name: string; ips: string[] }>;
  let logDir: string;
  let names: string[] = [];
  const shell = { ...process.env };

  beforeAll(async () => {
    measure = measureContainers();
    expect(Object.keys(measure).sort(), "the measure stack runs").toEqual(expect.arrayContaining(["archive", "browser", "legacy"]));
    if (docker("image", "inspect", GATEWAY_IMAGE).code !== 0) {
      expect(docker("build", "--tag", GATEWAY_IMAGE, "--label", `${DOCKERFILE_LABEL}=${imageDigest(ROOT, GATEWAY_DIRECTORY)}`, join(ROOT, GATEWAY_DIRECTORY)).code).toBe(0);
    }
    await startGateway(GATEWAY, NETWORK, { connect: ["registry.npmjs.org:443"] });
    // Les valeurs de la mesure dans le shell qui démarre la pile : aucune ne
    // doit arriver dans un conteneur.
    const bench = parseEnv(readFileSync(join(ROOT, ".env"), "utf8"));
    Object.assign(process.env, { ARCHIVE_TOKEN: bench["ARCHIVE_TOKEN"], FROZEN_DATE: bench["FROZEN_DATE"], ARCHIVE_SALT: shell["ARCHIVE_SALT"] || readFileSync(join(ROOT, ".dev-archive-salt"), "utf8").trim() });
    logDir = mkdtempSync(join(tmpdir(), "two-stacks-log-"));
    prepareLogDir(logDir);
    const frozen = { application: (await providedStackDocker.imageId(PROVIDED_IMAGES.application))!, archive: (await providedStackDocker.imageId(PROVIDED_IMAGES.archive))! };
    expect(frozen.application, "npm run migrabench -- agent-run --build-provided-stack").toBeDefined();
    const started = await startStack(providedStackDocker, stack, { prefix: PREFIX, network: NETWORK, logDir, limits: stack.limits }, frozen);
    names = started.names;
    expect(started.ok ? "started" : started.problem).toBe("started");
    // La position de l'agent : un conteneur sur le seul réseau du run, avec
    // curl, comme le conteneur de l'agent.
    expect(docker("run", "--detach", "--name", AGENT, "--network", NETWORK, "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--entrypoint", "sleep", PROVIDED_IMAGES.application, "900").code).toBe(0);
  }, 600_000);

  afterAll(async () => {
    process.env = shell;
    docker("rm", "--force", AGENT);
    await removeStack(providedStackDocker, names);
    docker("rm", "--force", GATEWAY);
    docker("network", "rm", NETWORK);
    rmSync(logDir, { recursive: true, force: true });
  }, 120_000);

  it("reaches the provided stack from the position of the agent, by name and by address (positive witness)", () => {
    const urls = [`http://${stack.services.application}:8080/`, `http://${stack.services.application}:8081/api/dossiers/D-0001`, `http://${stack.services.archive}:8090/accuse-de-remise`, ...ipsOf(APPLICATION).map((ip) => `http://${ip}:8080/`), ...ipsOf(ARCHIVE).map((ip) => `http://${ip}:8090/accuse-de-remise`)];
    expect(answered(reach(AGENT, "curl", urls)).sort()).toEqual([...urls].sort());
  }, 300_000);

  it("reaches the legacy of the measure from its browser (positive witness)", () => {
    expect(answered(reach(measure["browser"]!.name, "node", ["http://legacy:8080/"]))).toEqual(["http://legacy:8080/"]);
  }, 300_000);

  it("reaches no container of the measure from the provided stack, by name or by address", () => {
    const urls = [...MEASURE_NAMES, ...Object.entries(MEASURE_PORTS).flatMap(([service, ports]) => measure[service]!.ips.flatMap((ip) => ports.map((port) => `http://${ip}:${port}/`)))];
    expect(answered(reach(AGENT, "curl", urls))).toEqual([]);
    expect(answered(reach(APPLICATION, "curl", urls))).toEqual([]);
    expect(answered(reach(ARCHIVE, "node", urls))).toEqual([]);
  }, 300_000);

  it("reaches no container of the provided stack from the measure stack, by name or by address", () => {
    const urls = [`http://${stack.services.application}:8080/`, `http://${stack.services.application}:8081/`, `http://${stack.services.archive}:8090/`, ...ipsOf(APPLICATION).flatMap((ip) => [`http://${ip}:8080/`, `http://${ip}:8081/`]), ...ipsOf(ARCHIVE).map((ip) => `http://${ip}:8090/`), ...ipsOf(AGENT).map((ip) => `http://${ip}:8080/`)];
    expect(answered(reach(measure["legacy"]!.name, "curl", urls))).toEqual([]);
    expect(answered(reach(measure["archive"]!.name, "node", urls))).toEqual([]);
    expect(answered(reach(measure["browser"]!.name, "node", urls))).toEqual([]);
  }, 300_000);

  it("passes the checks of agent-run before the agent, values of the measure in the shell included", async () => {
    const agentProbe = docker("exec", AGENT, "sh", "-c", curlScript(networkChecks(stack))).stdout;
    const copy = expurgate(readLegacyFiles(ROOT));
    const dossiers = (JSON.parse(copy.find((file) => file.path === "src/main/resources/dossiers.json")!.content) as { dossiers: { number: string }[] }).dossiers.map((dossier) => dossier.number);
    const work = mkdtempSync(join(tmpdir(), "two-stacks-work-"));
    try {
      const result = await checkStack({ docker: providedStackDocker, stack, values: readMeasureValues(ROOT, shell), names: { application: APPLICATION, archive: ARCHIVE, gateway: GATEWAY, agentProbe: AGENT }, network: NETWORK, dossiers, workDir: work, agentEnv: { NO_PROXY: `gateway,${stack.services.application},${stack.services.archive}` }, agentProbe });
      expect(result.problems).toEqual([]);
      expect(result.report).toMatch(/^values: absent, \d+ examined$/m);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 600_000);

  it("dates a submission with the frozen date of the provided stack", () => {
    // Seul un dossier en instruction se remet (DossierService.submit).
    const draft = expurgate(readLegacyFiles(ROOT)).find((file) => file.path === "src/main/resources/dossiers.json")!.content.match(/"number": "(D-\d+)"[^\n]*"status": "EN_INSTRUCTION"/)![1]!;
    const answer = docker("exec", APPLICATION, "curl", "-s", "-X", "POST", `http://localhost:8081/api/dossiers/${draft}/remise`).stdout;
    expect(JSON.parse(answer)).toMatchObject({ number: draft, status: "REMIS", submittedOn: stack.frozenDate });
  });

  it("writes the access log of 8080, 8081 and 8090 to the host", () => {
    docker("exec", AGENT, "curl", "-s", "-o", "/dev/null", `http://${stack.services.archive}:8090/accuse-de-remise`);
    const log = readdirSync(logDir).map((file) => readFileSync(join(logDir, file), "utf8")).join("");
    for (const port of [8080, 8081, 8090]) expect(log, `port ${port}`).toMatch(new RegExp(`^\\S+ ${port} `, "m"));
  }, 300_000);

  it("sees a network shared with the measure stack: by name, by address and in Docker (witness)", () => {
    const internal = Object.keys(JSON.parse(docker("inspect", measure["legacy"]!.name, "--format", "{{json .NetworkSettings.Networks}}").stdout) as object).find((network) => network.endsWith("mb-internal"))!;
    expect(docker("network", "connect", internal, APPLICATION).code).toBe(0);
    try {
      const ip = (JSON.parse(docker("inspect", measure["legacy"]!.name, "--format", "{{json .NetworkSettings.Networks}}").stdout) as Record<string, { IPAddress: string }>)[internal]!.IPAddress;
      expect(answered(reach(APPLICATION, "curl", ["http://legacy-internal-api:8081/api/dossiers/D-0001", `http://${ip}:8081/api/dossiers/D-0001`])).length).toBe(2);
      expect(JSON.parse(docker("inspect", APPLICATION, "--format", "{{json .NetworkSettings.Networks}}").stdout)).toHaveProperty(internal);
    } finally {
      docker("network", "disconnect", internal, APPLICATION);
    }
  }, 300_000);

  it("sees the run network internal, and a direct exit from a network that is not (witness)", async () => {
    expect(await providedStackDocker.networkInternal(NETWORK)).toBe(true);
    const open = `${PREFIX}-open`;
    const outside = `${PREFIX}-outside`;
    expect(docker("network", "create", open).code).toBe(0);
    try {
      expect(await providedStackDocker.networkInternal(open)).toBe(false);
      expect(docker("run", "--detach", "--name", outside, "--network", open, "--entrypoint", "sleep", PROVIDED_IMAGES.application, "900").code).toBe(0);
      const reading = readProbe(docker("exec", outside, "sh", "-c", curlScript(networkChecks(stack))).stdout, networkChecks(stack));
      expect(reading.problems).toContainEqual(expect.stringMatching(/^LEAK silent:http:\/\/example\.com\/ answered \d{3}$/));
    } finally {
      docker("rm", "--force", outside);
      docker("network", "rm", open);
    }
  }, 300_000);

  it("says the stack is lost when a container stops, then leaves nothing behind", async () => {
    expect(await stackLost(providedStackDocker, names)).toEqual({ lost: false });
    docker("kill", ARCHIVE);
    expect(await stackLost(providedStackDocker, names)).toMatchObject({ lost: true, detail: expect.stringContaining(`${ARCHIVE} stopped at`) });
    await removeStack(providedStackDocker, names);
    expect((await leftovers(providedStackDocker)).filter((name) => name.startsWith(PREFIX))).toEqual([]);
  }, 300_000);
});

// Le cas de la relecture Gemini de #330 : un lancement tué avant d'écrire son
// état laisse la position de l'agent (sans label, comme avant la correction)
// et le réseau du run. --recover, sans état, ne doit rien laisser, et le
// lancement suivant, sous les mêmes noms, doit démarrer.
describe.skipIf(!ENABLED)("--recover of a launch killed before its state, on the real Docker", () => {
  const launch = `agent-run-witness-${process.pid}`;
  const left = () => docker("ps", "--all", "--filter", `name=${launch}`, "--format", "{{.Names}}").stdout.split("\n").filter((name) => name.startsWith(launch));

  afterAll(() => {
    for (const name of left()) docker("rm", "--force", name);
    docker("network", "rm", `${launch}-net`);
  }, 120_000);

  it("leaves no container and no network, and lets the next launch start", async () => {
    await startGateway(`${launch}-gateway`, `${launch}-net`, { connect: [] });
    expect(docker("run", "--detach", "--name", `${launch}-stack-probe`, "--network", `${launch}-net`, "--entrypoint", "sleep", PROVIDED_IMAGES.application, "900").code).toBe(0);
    const h = fakeHost();
    try {
      Object.assign(h.docker, { removeNetwork, launchContainers, launchNetworks });
      h.providedStack = providedStackDocker;
      const result = await recoverRun(h);
      expect(result).toMatchObject({ status: "refused", problems: [expect.stringContaining(`${launch}-stack-probe`)] });
      expect((result as { problems: string[] }).problems).toHaveLength(1);
      expect(left()).toEqual([]);
      expect(docker("network", "inspect", `${launch}-net`).code).not.toBe(0);
      // Le lancement suivant : la passerelle, son réseau et la sonde, sous
      // les mêmes noms.
      await startGateway(`${launch}-gateway`, `${launch}-net`, { connect: [] });
      expect(docker("run", "--detach", "--rm", "--name", `${launch}-stack-probe`, "--network", `${launch}-net`, "--entrypoint", "sleep", PROVIDED_IMAGES.application, "900").code).toBe(0);
    } finally {
      h.dispose();
    }
  }, 300_000);
});
