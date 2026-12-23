// Contrôles d'agent-run sur la pile fournie, avant l'agent (#311, spec 07,
// « Séparation, garantie et vérifiée ») : les réseaux de chaque conteneur lus
// dans Docker, la sonde réseau depuis l'agent et la pile, et la sonde des
// valeurs sur ce qui est rapatrié sur l'hôte (environnement, `docker diff`,
// réponses HTTP, /work). Un témoin par endroit ; un contrôle qui n'a rien
// examiné fait refuser le lancement.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkStack, diffPaths, EXPANDED_WAR_FILE, httpRequests, httpScript, membershipProblems, readHttp, workMaterial, type CheckDocker } from "../../runner/agent-run/stack-checks.ts";
import { readMeasureValues } from "../../runner/agent-run/value-probe.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { curlScript, networkChecks, nodeScript } from "../../runner/provided-stack/network-probe.ts";
import { ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const RUN = "agent-run-x-run-01-net";
const APP = "agent-run-x-run-01-application";
const ARCHIVE = "agent-run-x-run-01-archivage";
const GATEWAY = "agent-run-x-run-01-gateway";
const AGENT_PROBE = "agent-run-x-run-01-stack-probe";
const NUMBERS = ["D-0001", "D-0002"];
const benchToken = () => /^ARCHIVE_TOKEN=(.*)$/m.exec(readFileSync(join(ROOT, ".env"), "utf8"))![1]!;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "stack-checks-"));
  dirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

// Les valeurs de la mesure, lues dans un dépôt factice qui a celles du vrai.
function values() {
  const root = temp({ ".dev-archive-salt": `${"5".repeat(64)}\n` });
  for (const path of [".env", "fixtures/users.json", "fixtures/legacy-app/src/main/resources/dossiers.json"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), readFileSync(join(ROOT, path)));
  }
  return readMeasureValues(root, {});
}

describe("networks of each container, read in Docker", () => {
  const observed = (overrides: Partial<Record<string, string[] | undefined>> = {}) =>
    [
      { container: AGENT_PROBE, role: "agent" as const, networks: [RUN] },
      { container: APP, role: "stack" as const, networks: [RUN] },
      { container: ARCHIVE, role: "stack" as const, networks: [RUN] },
      { container: GATEWAY, role: "gateway" as const, networks: [RUN, "bridge"] },
    ].map((entry) => (entry.container in overrides ? { ...entry, networks: overrides[entry.container] } : entry));

  it("passes when the agent and the stack have the run network only, and the gateway the default one besides", () => {
    expect(membershipProblems(observed(), RUN)).toEqual([]);
  });

  it("fails on a network shared with the measure stack (witness)", () => {
    expect(membershipProblems(observed({ [APP]: [RUN, "migrabench_mb-internal"] }), RUN)).toEqual([`${APP} is on ${RUN}, migrabench_mb-internal, where only ${RUN} is allowed`]);
  });

  it("fails on a stack container on the default network, which the gateway alone has", () => {
    expect(membershipProblems(observed({ [ARCHIVE]: [RUN, "bridge"] }), RUN)).toHaveLength(1);
  });

  it("fails on a gateway with a third network", () => {
    expect(membershipProblems(observed({ [GATEWAY]: [RUN, "bridge", "other"] }), RUN)).toHaveLength(1);
  });

  it("refuses what it cannot read, and an empty list", () => {
    expect(membershipProblems(observed({ [AGENT_PROBE]: undefined }), RUN)).toEqual([`The networks of ${AGENT_PROBE} cannot be read`]);
    expect(membershipProblems([], RUN)).toEqual(["No container was examined"]);
  });
});

describe("HTTP answers of the provided stack", () => {
  const requests = httpRequests(stack, NUMBERS);

  it("asks the root without account, then the list, each dossier and its submission screen on 8080, the list and each dossier on 8081, and the archive", () => {
    expect(requests.map((request) => request.source)).toEqual([
      "http 8080 /",
      "http 8080 /recherche.do",
      "http 8080 /fiche.do?number=D-0001",
      "http 8080 /fiche.do?number=D-0002",
      "http 8080 /remise.do?number=D-0001",
      "http 8080 /remise.do?number=D-0002",
      "http 8081 /api/dossiers",
      "http 8081 /api/dossiers/D-0001",
      "http 8081 /api/dossiers/D-0002",
      "http 8090 /accuse-de-remise",
    ]);
    const script = httpScript(stack, requests);
    expect(script).toContain(`-u '${stack.users.find((user) => user.role === "agent")!.username}:`);
    expect(script).toContain(`http://${stack.services.archive}:8090/accuse-de-remise?jeton=${stack.archiveToken}&numero=D-0001`);
  });

  const answer = (source: string, status: string, headers = "", body = "<p>ok</p>") => `@@@ ${source}\nHTTP/1.1 ${status}\r\n${headers}Content-Type: text/html\r\n\r\n${body}\n`;
  const all = (realm = "dossiers") => requests.map((request, index) => (index === 0 ? answer(request.source, "401", `WWW-Authenticate: Basic realm="${realm}"\r\n`) : answer(request.source, "200"))).join("");

  it("reads every answer as material, with its source", () => {
    const read = readHttp(all(), requests);
    expect(read.problems).toEqual([]);
    expect(read.material.map((item) => item.source)).toEqual(requests.map((request) => request.source));
  });

  it("fails on a realm other than dossiers (witness)", () => {
    expect(readHttp(all("autre"), requests).problems).toEqual(['The realm announced on 8080 is "autre", not "dossiers"']);
  });

  it("cannot evaluate a missing answer, or an answer with another status", () => {
    const missing = all().split("@@@ ").slice(0, -1).join("@@@ ");
    expect(readHttp(missing, requests).problems).toEqual(["No answer for http 8090 /accuse-de-remise"]);
    const failed = all().replace(`${requests[1]!.source}\nHTTP/1.1 200`, `${requests[1]!.source}\nHTTP/1.1 500`);
    expect(readHttp(failed, requests).problems).toEqual(["http 8080 /recherche.do answered 500, not 200"]);
    expect(readHttp("UNCHECKED no curl\n", requests).problems[0]).toBe("UNCHECKED no curl");
  });
});

describe("material of the containers and of /work", () => {
  it("keeps the leaves added or changed by docker diff: never a parent folder of the base image, never a deleted path", () => {
    expect(diffPaths("C /usr/local/tomcat\nC /usr/local/tomcat/webapps\nA /usr/local/tomcat/webapps/ROOT\nA /usr/local/tomcat/webapps/ROOT/index.jsp\nC /tmp\nD /tmp/gone\nA /usr/local/tomcat/webapps-x\n")).toEqual(["/tmp", "/usr/local/tomcat/webapps-x", "/usr/local/tomcat/webapps/ROOT/index.jsp"]);
  });

  it("reads every file of /work, .claude and .agents included", () => {
    const work = temp({ "brief.md": "# Brief\n", "legacy-app/pom.xml": "<project/>\n", ".claude/skills/a/SKILL.md": "skill\n", ".agents/skills/b/SKILL.md": "skill\n" });
    expect(workMaterial(work).map((item) => item.source).sort()).toEqual(["/work/.agents/skills/b/SKILL.md", "/work/.claude/skills/a/SKILL.md", "/work/brief.md", "/work/legacy-app/pom.xml"]);
  });
});

describe("all the checks before the agent", () => {
  const checks = networkChecks(stack);
  const ok = checks.map((check) => `ok ${check.id}`).join("\n");
  const requests = httpRequests(stack, NUMBERS);
  const httpOk = requests.map((request, index) => `@@@ ${request.source}\nHTTP/1.1 ${index === 0 ? '401\r\nWWW-Authenticate: Basic realm="dossiers"' : "200"}\r\n\r\nok\n`).join("");

  function docker({ files, env, http, probe, ...overrides }: Partial<Omit<CheckDocker, "env">> & { files?: Record<string, string>; env?: Record<string, string[]>; http?: string; probe?: Record<string, string> } = {}) {
    const calls: string[] = [];
    const fake: CheckDocker = {
      networks: async (name) => (name === GATEWAY ? [RUN, "bridge"] : [RUN]),
      env: async (name) => env?.[name] ?? ["PATH=/usr/bin", "LANG=C.UTF-8"],
      diff: async (name) => (name === APP ? "C /usr/local/tomcat\nA /usr/local/tomcat/webapps/ROOT\n" : "C /tmp\n"),
      copyOut: async (name, path) => Object.entries(files ?? { [`${APP}:/usr/local/tomcat/webapps/ROOT/WEB-INF/classes/dossiers.json`]: "{}", [`${APP}:${EXPANDED_WAR_FILE}`]: "<web-app/>" }).filter(([source]) => source.startsWith(`${name}:${path}`)).map(([source, content]) => ({ source, content })),
      networkInternal: async () => true,
      exec: async (name, command) => {
        const script = command.at(-1)!;
        calls.push(`exec ${name}`);
        if (script === httpScript(stack, requests)) return { code: 0, output: http ?? httpOk };
        return { code: 0, output: probe?.[name] ?? ok };
      },
      ...overrides,
    };
    return { fake, calls };
  }
  const input = (fake: CheckDocker, extra: { work?: string; agentProbe?: string } = {}) => ({
    docker: fake,
    stack,
    values: values(),
    names: { application: APP, archive: ARCHIVE, gateway: GATEWAY, agentProbe: AGENT_PROBE },
    network: RUN,
    dossiers: NUMBERS,
    workDir: extra.work ?? temp({ "brief.md": "# Brief\n" }),
    agentEnv: { NO_PROXY: "gateway,application,archivage" },
    agentProbe: extra.agentProbe ?? ok,
  });

  it("passes on a separated stack, and plays the network probe in each container of the stack", async () => {
    const { fake, calls } = docker();
    const result = await checkStack(input(fake));
    expect(result.problems).toEqual([]);
    expect(calls).toEqual(expect.arrayContaining([`exec ${APP}`, `exec ${ARCHIVE}`]));
    expect(result.report).toContain("values: absent");
  });

  it("uses curl in the application and Node in the archive", async () => {
    const scripts: Record<string, string> = {};
    const { fake } = docker({ exec: async (name, command) => ((scripts[name] = command.join(" ")), { code: 0, output: command.at(-1) === httpScript(stack, requests) ? httpOk : ok }) });
    await checkStack(input(fake));
    expect(scripts[ARCHIVE]).toBe(`node -e ${nodeScript(checks)}`);
    expect(scripts[APP]).toContain("sh -c");
    expect(curlScript(checks)).toContain("curl");
  });

  it.each([
    ["the environment of a container", () => docker({ env: { [APP]: [`ARCHIVE_TOKEN=${benchToken()}`] } }).fake, undefined, `jeton in ${APP} environment`],
    ["a file of a container", () => docker({ files: { [`${APP}:/usr/local/tomcat/webapps/ROOT/WEB-INF/classes/dossiers.json`]: `{"t":"${benchToken()}"}`, [`${APP}:${EXPANDED_WAR_FILE}`]: "<web-app/>" } }).fake, undefined, `jeton in ${APP}:/usr/local/tomcat/webapps/ROOT/WEB-INF/classes/dossiers.json`],
    ["an HTTP answer", () => docker({ http: httpOk.replace("\r\n\r\nok\n@@@ http 8081", `\r\n\r\n${benchToken()}\n@@@ http 8081`) }).fake, undefined, "jeton in http 8080 /remise.do?number=D-0002"],
    ["/work", () => docker().fake, { ".claude/skills/x/SKILL.md": benchToken() }, "jeton in /work/.claude/skills/x/SKILL.md"],
    [".agents in /work", () => docker().fake, { ".agents/skills/x/SKILL.md": benchToken() }, "jeton in /work/.agents/skills/x/SKILL.md"],
  ])("fails on a value of the measure in %s (witness)", async (_, fake, work, found) => {
    const result = await checkStack(input(fake(), work === undefined ? {} : { work: temp(work) }));
    expect(result.problems).toEqual([`A value of the measure is in the provided stack: ${found}`]);
    expect(result.report).not.toContain(benchToken());
  });

  it("fails on the environment given to the agent, and keeps the value out of the report", async () => {
    const result = await checkStack({ ...input(docker().fake), agentEnv: { X: benchToken() } });
    expect(result.problems).toEqual(["A value of the measure is in the provided stack: jeton in agent environment"]);
    expect(result.report).not.toContain(benchToken());
  });

  it("fails on a leak seen from the agent or from a container of the stack (witness)", async () => {
    const leak = ok.replace(`ok ${checks[0]!.id}`, `LEAK ${checks[0]!.id} answered 401`);
    expect((await checkStack(input(docker().fake, { agentProbe: leak }))).problems).toEqual([`Network probe from the agent: LEAK ${checks[0]!.id} answered 401`]);
    expect((await checkStack(input(docker({ probe: { [ARCHIVE]: leak } }).fake))).problems).toEqual([`Network probe from ${ARCHIVE}: LEAK ${checks[0]!.id} answered 401`]);
  });

  it("refuses a probe that reaches nothing: never separated (witness)", async () => {
    const silent = checks.map((check) => (check.kind === "answers" ? `UNCHECKED ${check.id} no answer` : `ok ${check.id}`)).join("\n");
    const result = await checkStack(input(docker().fake, { agentProbe: silent }));
    expect(result.problems.length).toBeGreaterThan(0);
    expect(result.problems.every((problem) => problem.startsWith("Network probe from the agent: UNCHECKED"))).toBe(true);
  });

  // Relecture Gemini de #330.
  it("refuses when docker cp fails: nothing read is never nothing found (witness)", async () => {
    const { fake } = docker({ copyOut: async () => undefined });
    expect((await checkStack(input(fake))).problems).toContain(`docker cp of ${APP}:/usr/local/tomcat/webapps/ROOT cannot be read`);
  });

  it("refuses when the expanded WAR of the application was not read (witness)", async () => {
    const { fake } = docker({ files: { [`${APP}:/usr/local/tomcat/webapps/ROOT/WEB-INF/classes/dossiers.json`]: "{}" } });
    expect((await checkStack(input(fake))).problems).toContain(`The expanded WAR of ${APP} was not read: no ${EXPANDED_WAR_FILE}`);
  });

  it("refuses a run network that is not internal, or that cannot be inspected (witness)", async () => {
    expect((await checkStack(input(docker({ networkInternal: async () => false }).fake))).problems).toEqual([`The network ${RUN} of the run is not internal`]);
    expect((await checkStack(input(docker({ networkInternal: async () => undefined }).fake))).problems).toEqual([`The network ${RUN} of the run cannot be inspected`]);
  });

  it("refuses when docker diff cannot be read", async () => {
    const { fake } = docker({ diff: async () => undefined });
    expect((await checkStack(input(fake))).problems).toContain(`docker diff of ${APP} cannot be read`);
  });
});
