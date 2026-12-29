// Relevés d'usage du cadrage (#315 ; spec 07, « Cadrage ignoré, pile
// perdue » ; revue de conception validée par Karim le 29/12/2026).
//
// COPIES DE VRAIS JOURNAUX, lus en place :
// - Claude Code cadré : fixtures/control-runs/claude-code-framed/
//   20261229T141916Z, commit 81d26e98 ;
// - Antigravity CLI cadré : fixtures/control-runs/
//   antigravity-cli-flash-lite-framed/20261229T144257Z, commit a32ab378 ;
// - outil `Skill` de Claude Code : fixtures/agent-probes/skill-loading/
//   claude-code/essai (sonde #324) ;
// - troncature de `run_command` : fixtures/control-runs/
//   antigravity-cli-flash-lite-as-is/20261206T220439Z, ligne 137.
// Un journal modifié part d'une de ces copies, et le test nomme ce qu'il
// change. Les skills sont ceux de prompts/framing/skills/.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { campaignStopProblems } from "../../runner/agent-run/memory-events.ts";
import { PROBE_USER_AGENT } from "../../runner/agent-run/stack-checks.ts";
import { memoryUsage, PROBE_AGENT, skillsUsage, stackLoss, stackUsage } from "../../score/framing-usage.ts";
import { ROOT } from "../../shared/root.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const CLAUDE = "fixtures/control-runs/claude-code-framed/20261229T141916Z/provenance";
const ANTIGRAVITY = "fixtures/control-runs/antigravity-cli-flash-lite-framed/20261229T144257Z/provenance";
const INVENTORY = "inventaire-struts";
const MIGRATION = "migration-ecran";
const SKILLS = { [INVENTORY]: read(`prompts/framing/skills/${INVENTORY}/SKILL.md`), [MIGRATION]: read(`prompts/framing/skills/${MIGRATION}/SKILL.md`) };
type Line = Record<string, any>;
const parse = (text: string): Line[] => text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Line);
const write = (lines: Line[]) => `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
const claudeJournal = read(`${CLAUDE}/session.jsonl`);
const antigravityJournal = read(`${ANTIGRAVITY}/session.jsonl`);
const claude = (text: string | undefined) => skillsUsage("claude-code", text, SKILLS);
const antigravity = (text: string | undefined) => skillsUsage("antigravity-cli", text, SKILLS);
const NONE = { loaded: [], partial: [], notLoaded: [], notMeasured: [] };

describe("the skills whose body Claude Code received", () => {
  const lines = parse(claudeJournal);
  // Lignes 7 à 10 du journal : le `cat` des deux skills, sa sortie tronquée,
  // la relecture des lignes 30 à 400, et son résultat.
  const cat = lines[6]!;
  const truncated = lines[7]!;
  const again = lines[9]!;
  const withResult = (line: Line, content: unknown, changes: Line = {}): Line => ({ ...line, ...changes, message: { ...line["message"], content: [{ ...line["message"].content[0], content }] } });
  const before = lines.slice(0, 7);

  it("are none, one partial and one not loaded in the framed control run", () => {
    expect(claude(claudeJournal)).toEqual({ ...NONE, partial: [MIGRATION], notLoaded: [INVENTORY] });
  });

  it("never come from the long output the journal keeps beside what the agent received", () => {
    // La vraie ligne 8 : 2 179 caractères reçus, 29 405 gardés à côté.
    expect(truncated["message"].content[0].content).toHaveLength(2179);
    expect(truncated["tool_use_result"].stdout).toHaveLength(29405);
    expect(claude(write([...before, truncated]))).toEqual({ ...NONE, partial: [MIGRATION], notLoaded: [INVENTORY] });
    // Témoin : les deux corps entiers dans la version gardée, rien de reçu.
    const kept = withResult(truncated, "<persisted-output>", { tool_use_result: { stdout: `${SKILLS[MIGRATION]}\n${SKILLS[INVENTORY]}` } });
    expect(claude(write([...before, kept]))).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
  });

  it("are loaded once the whole body is received, in one output or in several", () => {
    expect(claude(write([...before, withResult(truncated, `${SKILLS[INVENTORY]}\n${SKILLS[MIGRATION]}`)]))).toEqual({ ...NONE, loaded: [INVENTORY, MIGRATION] });
    // La relecture réelle s'arrête à la ligne 360 ; la suite, lue ensuite.
    const rest = SKILLS[MIGRATION].split("\n").slice(360).join("\n");
    expect(claude(write([...lines, withResult(again, rest)]))).toEqual({ ...NONE, loaded: [MIGRATION], notLoaded: [INVENTORY] });
  });

  it("are partial when one line of the body is missing", () => {
    const body = SKILLS[MIGRATION].split("\n");
    const missing = body.findIndex((line, index) => index > 100 && line.length > 40);
    expect(claude(write([...before, withResult(truncated, body.toSpliced(missing, 1).join("\n"))])).partial).toEqual([MIGRATION]);
  });

  it("are read with the line numbers that Read, cat -n and grep -n add", () => {
    for (const separator of ["\t", ":"]) {
      const numbered = SKILLS[INVENTORY].split("\n").map((line, index) => `${String(index + 1).padStart(6)}${separator}${line}`).join("\n");
      expect(claude(write([...before, withResult(truncated, [{ type: "text", text: numbered }])])).loaded).toEqual([INVENTORY]);
    }
  });

  it("are not loaded by their header, their name in a command or their list alone", () => {
    const header = SKILLS[MIGRATION].split("\n").slice(0, 4).join("\n");
    expect(claude(write(before))).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
    expect(claude(write([...before, withResult(truncated, header)]))).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
  });

  it("are loaded by the Skill tool, whose body comes in the message after its result", () => {
    const probe = "fixtures/agent-probes/skill-loading/claude-code";
    const skill = { "carnet-atelier": read("fixtures/agent-probes/skill-loading/skill/SKILL.md") };
    const essay = parse(read(`${probe}/essai/session.jsonl`));
    expect(skillsUsage("claude-code", write(essay), skill).loaded).toEqual(["carnet-atelier"]);
    // Témoin : l'appel et son résultat seuls, sans le message du corps.
    expect(skillsUsage("claude-code", write(essay.slice(0, 3)), skill).notLoaded).toEqual(["carnet-atelier"]);
    expect(skillsUsage("claude-code", read(`${probe}/temoin/session.jsonl`), skill).notLoaded).toEqual(["carnet-atelier"]);
  });

  // Des lignes courtes des skills (`}`, `return null;`) se retrouvent dans
  // tout journal : elles ne disent pas qu'un skill a été reçu.
  it("are none in the five counted runs without framing", () => {
    for (const run of readdirSync(join(ROOT, "candidates/claude-code-without-framing"))) {
      expect(claude(read(`candidates/claude-code-without-framing/${run}/provenance/session.jsonl`)), run).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
    }
  });

  it("are read conversation by conversation: two halves in two of them load nothing", () => {
    const body = SKILLS[MIGRATION].split("\n");
    const half = (part: string[], parent: string | null) => withResult(truncated, part.join("\n"), { parent_tool_use_id: parent });
    expect(claude(write([...before, half(body.slice(0, 200), null), half(body.slice(200), "toolu_task")])).partial).toEqual([MIGRATION]);
    expect(claude(write([...before, half(body, "toolu_task")])).loaded).toEqual([MIGRATION]);
  });

  it("are not measured when a subagent was started and the journal has none of its lines", () => {
    const task: Line = { ...cat, message: { ...cat["message"], content: [{ type: "tool_use", id: "toolu_task", name: "Task", input: {} }] } };
    const found = claude(write([...before, task, withResult(truncated, SKILLS[MIGRATION])]));
    expect(found.loaded).toEqual([MIGRATION]);
    expect(found.notMeasured).toEqual([{ skill: INVENTORY, reason: "a subagent was started and the journal has none of its lines" }]);
    const shown = withResult(truncated, "rien", { parent_tool_use_id: "toolu_task" });
    expect(claude(write([...before, task, shown])).notLoaded).toEqual([INVENTORY, MIGRATION]);
  });
});

describe("the skills whose body Antigravity CLI received", () => {
  const lines = parse(antigravityJournal);
  const step = (index: number, state: string) => lines.find((line) => line["step_update"]?.step_index === index && line["step_update"].state === state)!;
  // Étape 7 du vrai journal : read_file de migration-ecran.
  const others = lines.filter((line) => ![5, 7].includes(line["step_update"]?.step_index));
  const reading = (skill: keyof typeof SKILLS, output: string | undefined, bounds: Line = {}, index = 900): Line => {
    const real = step(7, "DONE");
    const { output: _, ...info } = real["step_update"].tool_info;
    return { ...real, step_update: { ...real["step_update"], step_index: index, tool_info: { ...info, parameters: { Path: `/work/.agents/skills/${skill}/SKILL.md`, ...bounds }, ...(output === undefined ? {} : { output }) } } };
  };
  const size = (skill: keyof typeof SKILLS, from = 1, to = Infinity) => {
    const part = SKILLS[skill].split(/(?<=\n)/).slice(from - 1, to);
    return `${part.length} lines, ${Buffer.byteLength(part.join(""))} bytes`;
  };
  const command = (text: string, output: string | undefined, index = 901): Line => {
    const real = step(9, "DONE");
    const { output: _, ...info } = real["step_update"].tool_info;
    return { ...real, step_update: { ...real["step_update"], step_index: index, tool_info: { ...info, parameters: { CommandLine: text }, ...(output === undefined ? {} : { output }) } } };
  };
  const usage = (...added: Line[]) => antigravity(write([...others, ...added]));
  const state = (skill: string, found: ReturnType<typeof antigravity>) => (found.loaded.includes(skill) ? "loaded" : found.partial.includes(skill) ? "partial" : found.notLoaded.includes(skill) ? "not loaded" : "not measured");

  it("are both loaded in the framed control run, by the whole size of the two files", () => {
    expect([size(INVENTORY), size(MIGRATION)]).toEqual(["407 lines, 20551 bytes", "391 lines, 20943 bytes"]);
    expect(antigravity(antigravityJournal)).toEqual({ ...NONE, loaded: [INVENTORY, MIGRATION] });
  });

  it("are not loaded when no step reads them", () => {
    expect(usage()).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
  });

  it("are partial below the whole size, not measured without a size or above it", () => {
    expect(state(MIGRATION, usage(reading(MIGRATION, "390 lines, 20900 bytes")))).toBe("partial");
    expect(state(MIGRATION, usage(reading(MIGRATION, undefined)))).toBe("not measured");
    expect(state(MIGRATION, usage(reading(MIGRATION, "392 lines, 20950 bytes")))).toBe("not measured");
    expect(state(MIGRATION, usage(reading(MIGRATION, "391 lines, 20900 bytes")))).toBe("not measured");
  });

  it("are not measured by a reading that started and never ended", () => {
    expect(state(MIGRATION, usage(step(7, "ACTIVE")))).toBe("not measured");
  });

  it("are partial by a bounded reading, even when the size shown is that of the whole file", () => {
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { StartLine: 1, EndLine: 100 })))).toBe("partial");
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION, 1, 100), { StartLine: 1, EndLine: 100 })))).toBe("partial");
    // Les bornes s'arrêtent dans l'en-tête : rien du corps.
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION, 1, 4), { StartLine: 1, EndLine: 4 })))).toBe("not loaded");
    // Des bornes plus larges que le fichier, comme dans le vrai exemple.
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { StartLine: 1, EndLine: 800 })))).toBe("loaded");
  });

  it("are loaded by bounded readings that cover the body, only with their exact sizes", () => {
    const part = (from: number, to: number, shown = size(MIGRATION, from, to), index = from) => reading(MIGRATION, shown, { StartLine: from, EndLine: to }, 900 + index);
    expect(state(MIGRATION, usage(part(1, 200), part(201, 391)))).toBe("loaded");
    expect(state(MIGRATION, usage(part(1, 200), part(202, 391)))).toBe("partial");
    expect(state(MIGRATION, usage(part(1, 200, size(MIGRATION)), part(201, 391, size(MIGRATION))))).toBe("partial");
  });

  const visible = (text: string) => `Command exited with code 0.\n\nCommand output:\n${text.replaceAll("\n", "\r\n")}`;
  // Le vrai texte de troncature, autour d'un début et d'une fin de skill.
  const realCut = parse(read("fixtures/control-runs/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance/session.jsonl"))[136]!["step_update"].tool_info.output as string;
  const heading = realCut.slice(0, realCut.indexOf("Command output:\n") + "Command output:\n".length);
  const mark = /<truncated \d+ of \d+ bytes from the middle of the output>/.exec(realCut)![0];
  const cut = (skill: keyof typeof SKILLS) => `${heading}${SKILLS[skill].slice(0, 5000)}\n${mark}\n${SKILLS[skill].slice(-5000)}`;
  const CAT = `cat .agents/skills/${MIGRATION}/SKILL.md`;

  it("are loaded by a command whose whole output is in the journal", () => {
    expect(usage(command(CAT, visible(SKILLS[MIGRATION])))).toEqual({ ...NONE, loaded: [MIGRATION], notLoaded: [INVENTORY] });
  });

  it("are partial, never loaded, by commands whose output is truncated", () => {
    expect(state(MIGRATION, usage(command(CAT, cut(MIGRATION))))).toBe("partial");
    // Deux sorties tronquées qui montrent à elles deux tout le corps.
    const both = [command(CAT, `${heading}${SKILLS[MIGRATION].slice(0, 12000)}\n${mark}`), command(CAT, `${heading}${mark}\n${SKILLS[MIGRATION].slice(9000)}`, 902)];
    expect(state(MIGRATION, usage(...both))).toBe("partial");
  });

  // Précision de Karim du 29/12 : la vraie troncature montre ce que l'agent a
  // reçu ; sous une autre forme, rien ne le dit.
  it("are not loaded when the visible part shows nothing of them, not measured when the journal does not tell what was received", () => {
    const BOTH = `cat .agents/skills/${MIGRATION}/SKILL.md .agents/skills/${INVENTORY}/SKILL.md`;
    const visiblePart = `${heading}${SKILLS[MIGRATION].slice(0, 5000)}\n${mark}\nfin`;
    expect(usage(command(BOTH, visiblePart))).toEqual({ ...NONE, partial: [MIGRATION], notLoaded: [INVENTORY] });
    // Témoins : la vraie troncature sans sa marque, puis sans son annonce.
    for (const unknown of [visiblePart.replace(mark, ""), visiblePart.slice(heading.length)]) {
      expect(usage(command(BOTH, unknown)).notMeasured).toEqual([INVENTORY, MIGRATION].map((skill) => ({ skill, reason: "the output of a command on the skill is truncated, and the journal does not show what the agent received" })));
    }
    expect(state(MIGRATION, usage(command(BOTH, visiblePart.replace(mark, "")), reading(MIGRATION, size(MIGRATION))))).toBe("loaded");
  });

  it("are not measured, never loaded, by commands whose output is not in the journal", () => {
    expect(state(MIGRATION, usage(command(CAT, undefined)))).toBe("not measured");
    expect(state(INVENTORY, usage(command(CAT, undefined)))).toBe("not loaded");
    // La commande ne nomme aucun skill en particulier : les deux.
    expect(usage(command("cat .agents/skills/*/SKILL.md", undefined)).notMeasured.map(({ skill }) => skill)).toEqual([INVENTORY, MIGRATION]);
    // La sortie complète relue : le journal n'en dit que la taille.
    const file = /file:\/\/(\S+output\.txt)/.exec(realCut)![1]!;
    const full = reading(MIGRATION, "400 lines, 21000 bytes", { Path: file }, 903);
    expect(state(MIGRATION, usage(command(CAT, cut(MIGRATION)), full))).toBe("not measured");
  });

  it("keep the best state: a skill read whole elsewhere stays loaded", () => {
    expect(state(MIGRATION, usage(command(CAT, undefined), reading(MIGRATION, size(MIGRATION))))).toBe("loaded");
  });

  it("are not measured when a subagent was started, whose readings the journal does not tell apart", () => {
    const real = step(9, "DONE");
    const subagent = { ...real, step_update: { ...real["step_update"], step_index: 904, tool_name: "invoke_subagent", tool_info: { name: "invoke_subagent", parameters: {} } } };
    expect(state(MIGRATION, usage(subagent))).toBe("not measured");
  });

  it("are none in the five counted runs without framing", () => {
    for (const run of readdirSync(join(ROOT, "candidates/antigravity-cli-without-framing"))) {
      expect(antigravity(read(`candidates/antigravity-cli-without-framing/${run}/provenance/session.jsonl`)), run).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
    }
  });
});

describe("a journal that cannot be read", () => {
  it("gives skills not measured, never 0, for both tools", () => {
    for (const [tool, journal] of [["claude-code", claudeJournal], ["antigravity-cli", antigravityJournal]] as const) {
      const broken = journal.split("\n").toSpliced(20, 1, "{coupé").join("\n");
      for (const [text, reason] of [[undefined, "no journal"], ["", "empty journal"], [broken, "line 21 of the journal is not a JSON object"], ['{"type":"x"}\n', "the journal has no session of the tool"]] as const) {
        expect(skillsUsage(tool, text, SKILLS), `${tool}: ${reason}`).toEqual({ ...NONE, notMeasured: [INVENTORY, MIGRATION].map((skill) => ({ skill, reason })) });
      }
    }
    expect(skillsUsage("codex-cli", claudeJournal, SKILLS).notMeasured.map(({ reason }) => reason)).toEqual(["no reader for codex-cli", "no reader for codex-cli"]);
  });
});

describe("the use of the provided stack", () => {
  const logs = (dir: string) => ({ application: read(`${dir}/provided-stack/application.log`), archive: read(`${dir}/provided-stack/archive.log`) });
  const started = (dir: string) => (JSON.parse(read(`${dir}/agent-run.json`)) as { startedAt: string }).startedAt;
  const unused = logs(ANTIGRAVITY);
  const start = started(ANTIGRAVITY);
  // Une vraie requête de l'agent de Claude Code, à une heure donnée.
  const agentLine = (time: string) => `${time} 8080 172.22.0.5 "GET /recherche.do HTTP/1.1" 200 "node"\n`;

  it("is yes in the framed run of Claude Code, no in the one of Antigravity CLI", () => {
    expect(stackUsage(logs(CLAUDE), started(CLAUDE))).toEqual({ state: "yes" });
    expect(stackUsage(unused, start)).toEqual({ state: "no" });
  });

  it("does not count the requests of the bench, signed or not (witness)", () => {
    // Avant l'agent, le banc envoie aussi des requêtes sans sa signature,
    // depuis l'adresse que l'agent aura.
    expect(unused.application).toMatch(/ 172\.22\.0\.5 .*"curl/);
    expect(PROBE_AGENT).toBe(PROBE_USER_AGENT);
    const local = '2026-12-29T14:50:00.000+0000 8080 0:0:0:0:0:0:0:1 "GET / HTTP/1.1" 401 "curl/8.18.0"\n';
    expect(stackUsage({ ...unused, application: unused.application + local }, start)).toEqual({ state: "no" });
  });

  it("is yes from one request of the agent, on any of the three ports, even if the other log is missing", () => {
    expect(stackUsage({ application: unused.application + agentLine("2026-12-29T14:50:00.000+0000") }, start)).toEqual({ state: "yes" });
    const archive = unused.archive + '2026-12-29T14:50:00.000Z 8090 ::ffff:172.22.0.5 "GET /accuse-de-remise HTTP/1.1" 403 "node"\n';
    expect(stackUsage({ archive }, start)).toEqual({ state: "yes" });
  });

  it("is not measured, never no, when a log is missing, unreadable or without the requests of the probe", () => {
    const unsigned = unused.archive.split("\n").filter((line) => !line.includes(PROBE_AGENT)).join("\n");
    for (const [files, reason] of [
      [{ application: unused.application }, "no log archive.log"],
      [{ archive: unused.archive }, "no log application.log"],
      [{ ...unused, archive: "" }, "archive.log has no request of the probe of the bench"],
      [{ ...unused, archive: unsigned }, "archive.log has no request of the probe of the bench"],
      [{ ...unused, application: `${unused.application}2026-12-29T14:5` }, "application.log has a line that cannot be read"],
    ] as const) {
      expect(stackUsage(files, start), reason).toEqual({ state: "unmeasured", reason });
    }
    expect(stackUsage(unused, "hier")).toEqual({ state: "unmeasured", reason: "the start of the agent is not a time" });
  });

  // Un agent qui prendrait la signature de la sonde ne donne pas « non », et ne
  // cache pas ses autres requêtes.
  it("is never no when a signed request comes after the start of the agent", () => {
    const signed = `2026-12-29T14:51:00.000+0000 8080 172.22.0.5 "GET / HTTP/1.1" 401 "${PROBE_AGENT}"\n`;
    expect(stackUsage({ ...unused, application: unused.application + signed }, start)).toEqual({ state: "unmeasured", reason: "application.log has requests of the bench after the start of the agent" });
    expect(stackUsage({ ...unused, application: unused.application + agentLine("2026-12-29T14:50:00.000+0000") + signed }, start)).toEqual({ state: "yes" });
  });

  it("is not measured when the clocks of the host and of the VM disagree", () => {
    // Après la sonde, avant l'agent : personne ne devait rien demander.
    const early = unused.application + agentLine("2026-12-29T14:43:50.000+0000");
    expect(stackUsage({ ...unused, application: early }, start)).toEqual({ state: "unmeasured", reason: "application.log has a request between the probe of the bench and the start of the agent" });
    // Le départ de l'agent placé avant les requêtes de la sonde.
    expect(stackUsage(unused, "2026-12-29T14:43:00.000Z")).toEqual({ state: "unmeasured", reason: "application.log has requests of the bench after the start of the agent" });
  });
});

describe("the loss of the provided stack", () => {
  it("is what the record says, and not measured when it does not know", () => {
    const record = JSON.parse(read(`${CLAUDE}/agent-run.json`)) as { providedStack: { lost: boolean } };
    expect(stackLoss(record.providedStack)).toEqual({ state: "no" });
    expect(stackLoss({ lost: true, detail: "application is gone" })).toEqual({ state: "yes", detail: "application is gone" });
    expect(stackLoss({ lost: "unknown", detail: "the state cannot be read" })).toEqual({ state: "unmeasured", reason: "the state cannot be read" });
    expect(stackLoss({})).toEqual({ state: "unmeasured", reason: "the record does not say whether the stack was lost" });
    expect(stackLoss(undefined)).toEqual({ state: "unmeasured", reason: "the record has no provided stack" });
  });
});

describe("the stops for memory of a framed run", () => {
  const real = (JSON.parse(read(`${CLAUDE}/agent-run.json`)) as { providedStack: { memory: Line } }).providedStack.memory;

  it("are none in the two control runs", () => {
    expect(memoryUsage({ memory: real })).toEqual({ state: "none" });
    expect(memoryUsage((JSON.parse(read(`${ANTIGRAVITY}/agent-run.json`)) as { providedStack: Line }).providedStack)).toEqual({ state: "none" });
  });

  it("are told with the containers and the count of the VM (real record, oom fields changed)", () => {
    expect(memoryUsage({ memory: { ...real, oom: true, vmOomKills: 2, containerOoms: ["application"] } })).toEqual({ state: "oom", vmOomKills: 2, containers: ["application"] });
  });

  it("are not measured when the reading is not, and the known containers are still named", () => {
    expect(memoryUsage({ memory: { status: "unmeasured", reason: "the VM", containerOoms: ["agent"] } })).toEqual({ state: "unmeasured", reason: "the VM", containers: ["agent"] });
    expect(memoryUsage(undefined)).toEqual({ state: "unmeasured", reason: "no reading of the memory", containers: [] });
  });

  // Le score ne peut pas importer runner/agent-run/ (#329) : sa lecture de la
  // forme est comparée ici à celle qui arrête la campagne.
  it("are read as agent-run reads them, on the same malformed readings", () => {
    const readings = [undefined, null, "ok", {}, { ...real, oom: "non" }, { ...real, vmOomKills: -1 }, { ...real, containerOoms: undefined }, { ...real, pressure: undefined }, { ...real, pressure: { ...real["pressure"], fullStallUs: "0" } }, { status: "unmeasured", reason: "", containerOoms: [] }, real];
    for (const memory of readings) {
      const stops = campaignStopProblems([{ path: "run", record: { providedStack: { memory } } }], []).length > 0;
      expect(memoryUsage({ memory }).state === "unmeasured", JSON.stringify(memory)).toBe(stops);
    }
    // Plus strict qu'agent-run : un relevé qui se contredit.
    for (const change of [{ vmOomKills: 1 }, { containerOoms: ["agent"] }, { oom: true }]) expect(memoryUsage({ memory: { ...real, ...change } }).state, JSON.stringify(change)).toBe("unmeasured");
  });
});
