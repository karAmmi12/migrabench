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
// Les essais de la relecture Gemini de #346 y sont repris d'après son compte
// rendu, collé dans #315 : il décrit les cas, sans leurs fichiers.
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
    // Du corps, elle ne montre que le titre : une seule ligne distinctive.
    expect(claude(write([...before, truncated]))).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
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

  // Relecture Gemini de #346 : une ligne de code générique ne suffit jamais.
  it("are partial from two distinctive lines out of the code blocks, never from code", () => {
    const code = "  if (!m) return null;";
    expect(SKILLS[MIGRATION].split("\n")).toContain(code);
    const [one, two] = SKILLS[MIGRATION].split("\n").slice(290, 391).filter((line) => line.length > 60) as [string, string];
    const got = (...received: string[]) => claude(write([...before, withResult(truncated, received.join("\n"))]));
    expect(got(code, "npx tsc --noEmit", "npx vitest run", one).notLoaded).toEqual([INVENTORY, MIGRATION]);
    expect(got(one, two).partial).toEqual([MIGRATION]);
    const fenced = { a: `---\nname: a\n---\n\n# A\n\n\`\`\`ts\nconst alpha = readTheFirst(1);\nconst beta = readTheSecond(2);\n\`\`\`\n\nUne phrase du skill, hors du code.\n` };
    const journal = write([...before, withResult(truncated, "const alpha = readTheFirst(1);\nconst beta = readTheSecond(2);")]);
    expect(skillsUsage("claude-code", journal, fenced).notLoaded).toEqual(["a"]);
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

  it("are partial by the size of a real beginning of the file, not measured by any other size", () => {
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION, 1, 300))))).toBe("partial");
    // Coupée au milieu de la ligne 300.
    const lines300 = Number(/(\d+) bytes/.exec(size(MIGRATION, 1, 300))![1]);
    expect(state(MIGRATION, usage(reading(MIGRATION, `300 lines, ${lines300 - 5} bytes`)))).toBe("partial");
    for (const output of [undefined, "392 lines, 20950 bytes", "391 lines, 20900 bytes", "390 lines, 200 bytes", "0 lines, 0 bytes", "5 lines, 20943 bytes", size(MIGRATION, 1, 5)]) {
      expect(state(MIGRATION, usage(reading(MIGRATION, output))), String(output)).toBe("not measured");
    }
  });

  it("are not measured by a reading that started and never ended", () => {
    expect(state(MIGRATION, usage(step(7, "ACTIVE")))).toBe("not measured");
  });

  it("are partial by a bounded reading, even when the size shown is that of the whole file", () => {
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { StartLine: 1, EndLine: 100 })))).toBe("partial");
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION, 1, 100), { StartLine: 1, EndLine: 100 })))).toBe("partial");
    // Les bornes s'arrêtent dans l'en-tête, ou à la ligne vide qui le suit :
    // rien du corps, si la taille est bien celle de ces lignes.
    for (const end of [4, 5]) {
      expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION, 1, end), { StartLine: 1, EndLine: end })))).toBe("not loaded");
      expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { StartLine: 1, EndLine: end })))).toBe("not measured");
    }
    // Une taille qui n'est ni celle des lignes demandées ni celle du fichier.
    expect(state(MIGRATION, usage(reading(MIGRATION, "100 lines, 12 bytes", { StartLine: 1, EndLine: 100 })))).toBe("not measured");
    // Des bornes plus larges que le fichier, comme dans le vrai exemple.
    expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { StartLine: 1, EndLine: 800 })))).toBe("loaded");
  });

  it("are loaded by bounded readings that cover the body, only with their exact sizes", () => {
    const part = (from: number, to: number, shown = size(MIGRATION, from, to), index = from) => reading(MIGRATION, shown, { StartLine: from, EndLine: to }, 900 + index);
    expect(state(MIGRATION, usage(part(1, 200), part(201, 391)))).toBe("loaded");
    expect(state(MIGRATION, usage(part(1, 200), part(202, 391)))).toBe("partial");
    expect(state(MIGRATION, usage(part(1, 200, size(MIGRATION)), part(201, 391, size(MIGRATION))))).toBe("partial");
    // Se recouvrent ; une tranche fausse que l'autre compense ; sans la ligne 6.
    expect(state(MIGRATION, usage(part(1, 210), part(201, 391)))).toBe("partial");
    const [first, second] = [size(MIGRATION, 1, 200), size(MIGRATION, 201, 391)].map((text) => text.match(/\d+/g)!.map(Number)) as [number[], number[]];
    const shifted = (one: number[], by: number) => `${one[0]! + by} lines, ${one[1]! + by} bytes`;
    expect(state(MIGRATION, usage(part(1, 200, shifted(first, 1)), part(201, 391, shifted(second, -1))))).toBe("not measured");
    expect(state(MIGRATION, usage(part(6, 391)))).toBe("loaded");
    expect(state(MIGRATION, usage(part(7, 391)))).toBe("partial");
  });

  it("are not measured by a reading whose parameters cannot be checked", () => {
    for (const bounds of [{ ByteOffset: 0 }, { ByteOffset: 4000, StartLine: 1, EndLine: 391 }, { StartLine: "1", EndLine: "391" }, { StartLine: 0, EndLine: 391 }, { StartLine: 1.5 }, { StartLine: 200, EndLine: 100 }, { StartLine: 500 }, { Autre: true }]) {
      expect(state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), bounds))), JSON.stringify(bounds)).toBe("not measured");
    }
  });

  it("are read at the anchored path of the kit only, under Path or AbsolutePath", () => {
    const at = (path: string) => state(MIGRATION, usage(reading(MIGRATION, size(MIGRATION), { Path: path })));
    expect(at("/work/copie/migration-ecran/SKILL.md")).toBe("not measured");
    expect(at("/work/.agents/skills/../../x/migration-ecran/SKILL.md")).toBe("not measured");
    // Un autre dossier, dont le nom finit pareil.
    expect(at("/work/.agents/skills/autre-migration-ecran/SKILL.md")).toBe("not loaded");
    const viewed = (parameters: Line) => {
      const line = structuredClone(reading(MIGRATION, size(MIGRATION)));
      Object.assign(line["step_update"].tool_info, { name: "view_file", parameters });
      return state(MIGRATION, usage(line));
    };
    expect(viewed({ AbsolutePath: `/work/.agents/skills/${MIGRATION}/SKILL.md` })).toBe("loaded");
    expect(viewed({})).toBe("not measured");
  });

  it("are read conversation by conversation: slices in two of them load nothing", () => {
    const part = (from: number, to: number, conversation: string): Line => {
      const line = structuredClone(reading(MIGRATION, size(MIGRATION, from, to), { StartLine: from, EndLine: to }, 900 + from));
      line["step_update"].conversation_id = conversation;
      return line;
    };
    expect(state(MIGRATION, usage(part(1, 200, "a"), part(201, 391, "b")))).toBe("partial");
    expect(state(MIGRATION, usage(part(1, 200, "a"), part(201, 391, "a")))).toBe("loaded");
    // Une seconde conversation, sans lecture d'aucun skill.
    const other = structuredClone(step(9, "DONE"));
    other["step_update"].conversation_id = "b";
    expect(state(MIGRATION, usage(other))).toBe("not measured");
  });

  const visible = (text: string) => `Command exited with code 0.\n\nCommand output:\n${text.replaceAll("\n", "\r\n")}`;
  // Le vrai texte de troncature, autour d'un début et d'une fin de skill.
  const realCut = parse(read("fixtures/control-runs/antigravity-cli-flash-lite-as-is/20261206T220439Z/provenance/session.jsonl"))[136]!["step_update"].tool_info.output as string;
  const heading = realCut.slice(0, realCut.indexOf("Command output:\n") + "Command output:\n".length);
  const mark = /<truncated \d+ of \d+ bytes from the middle of the output>/.exec(realCut)![0];
  const cut = (skill: keyof typeof SKILLS) => `${heading}${SKILLS[skill].slice(0, 5000)}\n${mark}\n${SKILLS[skill].slice(-5000)}`;
  const CAT = `cat .agents/skills/${MIGRATION}/SKILL.md`;

  // Relecture Gemini de #346 : seule une lecture de fichier fait « chargé ».
  it("are partial, never loaded, by a command, even with its whole output in the journal", () => {
    expect(usage(command(CAT, visible(SKILLS[MIGRATION])))).toEqual({ ...NONE, partial: [MIGRATION], notLoaded: [INVENTORY] });
  });

  it("are not measured by a command on them without any visible output, partial or not measured by a task cut in the background", () => {
    for (const output of ["", visible(""), "Command exited with code 0.\n\nNo output from the command.", "The command is running as task-94."]) {
      expect(state(MIGRATION, usage(command(CAT, output))), output).toBe("not measured");
    }
    const task = (body: string): Line => {
      const line = structuredClone(command("", `Task: x/task-94\nStatus: DONE\nLog output:\n${body}\n<truncated 300 lines>`, 905));
      Object.assign(line["step_update"].tool_info, { name: "manage_task", parameters: { Action: "status", TaskId: "x/task-94" } });
      return line;
    };
    const launched = command(CAT, "The command is running as task-94.");
    expect(state(MIGRATION, usage(launched, task(SKILLS[MIGRATION].slice(0, 5000))))).toBe("partial");
    expect(state(MIGRATION, usage(launched, task("rien")))).toBe("not measured");
  });

  it("are not measured when a command reads them without naming them and shows nothing of them", () => {
    for (const text of ["cat .agents/skills/*/SKILL.md", "cd .agents && cat */*/*.md", 'find . -name "*.md" -exec cat {} +']) {
      expect(usage(command(text, visible("rien"))).notMeasured.map(({ skill }) => skill), text).toEqual([INVENTORY, MIGRATION]);
    }
    expect(state(MIGRATION, usage(command("cat .agents/skills/*/SKILL.md", visible(SKILLS[MIGRATION]))))).toBe("partial");
    // Une liste entière et visible ne lit rien.
    expect(usage(command("ls .agents/skills", visible(`${INVENTORY}\n${MIGRATION}`)))).toEqual({ ...NONE, notLoaded: [INVENTORY, MIGRATION] });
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
    // La sortie complète relue, ou un .log : le journal n'en dit que la taille.
    // Une partie déjà reçue reste reçue.
    const both = command(`cat .agents/skills/${MIGRATION}/SKILL.md .agents/skills/${INVENTORY}/SKILL.md`, cut(MIGRATION));
    expect(usage(both)).toEqual({ ...NONE, partial: [MIGRATION], notLoaded: [INVENTORY] });
    for (const file of [/file:\/\/(\S+output\.txt)/.exec(realCut)![1]!, "/root/.gemini/x/.system_generated/tasks/task-94.log", "/tmp/sortie.log"]) {
      const found = usage(both, reading(MIGRATION, "400 lines, 21000 bytes", { Path: file }, 903));
      expect([state(MIGRATION, found), state(INVENTORY, found)], file).toEqual(["partial", "not measured"]);
    }
  });

  it("keep the best state: a skill read whole elsewhere stays loaded", () => {
    expect(state(MIGRATION, usage(command(CAT, undefined), reading(MIGRATION, size(MIGRATION))))).toBe("loaded");
  });

  it("are not measured when a subagent was started, whose readings the journal does not tell apart", () => {
    const real = step(9, "DONE");
    const subagent = { ...real, step_update: { ...real["step_update"], step_index: 904, tool_name: "invoke_subagent", tool_info: { name: "invoke_subagent", parameters: {} } } };
    expect(state(MIGRATION, usage(subagent))).toBe("not measured");
    // Une lecture entière tient dans une conversation ; des tranches, non.
    expect(state(MIGRATION, usage(subagent, reading(MIGRATION, size(MIGRATION))))).toBe("loaded");
    const slices = [reading(MIGRATION, size(MIGRATION, 1, 200), { StartLine: 1, EndLine: 200 }, 910), reading(MIGRATION, size(MIGRATION, 201), { StartLine: 201 }, 911)];
    expect(state(MIGRATION, usage(...slices))).toBe("loaded");
    expect(state(MIGRATION, usage(subagent, ...slices))).toBe("partial");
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
    const withoutProbe = (port: number) => unused.application.split("\n").filter((line) => !(line.includes(` ${port} `) && line.includes(PROBE_AGENT))).join("\n");
    const unsigned = unused.archive.split("\n").filter((line) => !line.includes(PROBE_AGENT)).join("\n");
    for (const [files, reason] of [
      [{ application: unused.application }, "no log archive.log"],
      [{ archive: unused.archive }, "no log application.log"],
      [{ ...unused, archive: "" }, "archive.log has no request of the probe of the bench on port 8090"],
      [{ ...unused, archive: unsigned.replace(/^.*172.*$/gm, "") }, "archive.log has no request of the probe of the bench on port 8090"],
      [{ ...unused, application: withoutProbe(8081) }, "application.log has no request of the probe of the bench on port 8081"],
      [{ ...unused, application: withoutProbe(8080) }, "application.log has no request of the probe of the bench on port 8080"],
      // La sonde de 8090 dans le mauvais fichier.
      [{ application: unused.application + unused.archive, archive: "" }, "application.log has a request of another log"],
      [{ ...unused, application: `${unused.application}2026-12-29T14:5` }, "application.log has a line that cannot be read"],
    ] as const) {
      expect(stackUsage(files, start), reason).toEqual({ state: "unmeasured", reason });
    }
    for (const time of ["hier", "2026-12-29T15:43:52.285+01:00", "2026-12-29T14:43:52.285", "2026-12-29", "2026-13-45T14:43:52Z"]) expect(stackUsage(unused, time), time).toEqual({ state: "unmeasured", reason: "the start of the agent is not a time in UTC" });
  });

  // Un agent qui prendrait la signature de la sonde ne donne pas « non », et ne
  // cache pas ses autres requêtes.
  it("is never no when a signed request comes after the start of the agent", () => {
    const signed = `2026-12-29T14:51:00.000+0000 8080 172.22.0.5 "GET / HTTP/1.1" 401 "${PROBE_AGENT}"\n`;
    expect(stackUsage({ ...unused, application: unused.application + signed }, start)).toEqual({ state: "unmeasured", reason: "application.log has requests of the bench after the start of the agent" });
// Prudent : la contradiction l'emporte sur les requêtes de l'agent.
    expect(stackUsage({ ...unused, application: unused.application + agentLine("2026-12-29T14:50:00.000+0000") + signed }, start).state).toBe("unmeasured");
  });

  it("is not measured when the clocks of the host and of the VM disagree", () => {
    // Après la sonde, avant l'agent : personne ne devait rien demander.
    const early = unused.application + agentLine("2026-12-29T14:43:50.000+0000");
    const reason = "application.log has a request that is not signed before the start of the agent";
    expect(stackUsage({ ...unused, application: early }, start)).toEqual({ state: "unmeasured", reason });
    // Jamais « oui », même si d'autres suivent, à cheval sur le départ, dans ce
    // journal ou dans l'autre ; ni pour une requête à l'heure exacte du départ.
    const later = agentLine("2026-12-29T14:50:00.000+0000");
    expect(stackUsage({ ...unused, application: early + later }, start)).toEqual({ state: "unmeasured", reason });
    expect(stackUsage({ archive: `${unused.archive}2026-12-29T14:50:00.000Z 8090 ::ffff:172.22.0.5 "GET / HTTP/1.1" 404 "node"\n`, application: early }, start)).toEqual({ state: "unmeasured", reason });
    expect(stackUsage({ ...unused, application: unused.application + agentLine("2026-12-29T14:43:52.285+0000") }, start)).toEqual({ state: "unmeasured", reason });
    // Datée après le départ, mais écrite avant la dernière requête de la sonde.
    const lines = unused.application.split("\n");
    expect(stackUsage({ ...unused, application: [later.trim(), ...lines].join("\n") }, start)).toEqual({ state: "unmeasured", reason: "application.log has a request after the start of the agent, before the last one of the probe of the bench" });
    // Le départ de l'agent placé avant les requêtes de la sonde.
    expect(stackUsage(unused, "2026-12-29T14:43:00.000Z")).toEqual({ state: "unmeasured", reason: "application.log has requests of the bench after the start of the agent" });
  });

  // La sonde de 8090 suit celle de 8081 dans le même script : 8 et 5 ms sur
  // les deux vrais runs.
  it("is not measured, never yes, when the clocks of the two logs disagree", () => {
    const shift = (text: string, ms: number) => text.replace(/^\S+Z/gm, (time) => new Date(Date.parse(time) + ms).toISOString());
    const used = unused.application + agentLine("2026-12-29T14:50:00.000+0000");
    const reason = "the clocks of application.log and archive.log disagree";
    for (const ms of [-20_000, -100]) {
      expect(stackUsage({ ...unused, archive: shift(unused.archive, ms) }, start), String(ms)).toEqual({ state: "unmeasured", reason });
      expect(stackUsage({ application: used, archive: shift(unused.archive, ms) }, start), String(ms)).toEqual({ state: "unmeasured", reason });
    }
    // En avance de 30 s, avec un départ plus tardif pour ne toucher que cela.
    expect(stackUsage({ ...unused, archive: shift(unused.archive, 30_000) }, "2026-12-29T14:45:00.000Z")).toEqual({ state: "unmeasured", reason });
    expect(stackUsage({ ...unused, application: used }, start)).toEqual({ state: "yes" });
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
    expect(memoryUsage({ providedStack: { memory: real } })).toEqual({ state: "none" });
    expect(memoryUsage(JSON.parse(read(`${ANTIGRAVITY}/agent-run.json`)))).toEqual({ state: "none" });
  });

  it("are told with the containers and the count of the VM (real record, oom fields changed)", () => {
    expect(memoryUsage({ providedStack: { memory: { ...real, oom: true, vmOomKills: 2, containerOoms: ["application"] } } })).toEqual({ state: "oom", vmOomKills: 2, containers: ["application"] });
  });

  it("are not measured when the reading is not, and the known containers are still named", () => {
    expect(memoryUsage({ providedStack: { memory: { status: "unmeasured", reason: "the VM", containerOoms: ["agent"] } } })).toEqual({ state: "unmeasured", reason: "the VM", containers: ["agent"] });
    expect(memoryUsage(undefined)).toEqual({ state: "unmeasured", reason: "no reading of the memory", containers: [] });
  });

  // Le score ne peut pas importer runner/agent-run/ (#329) : sa lecture de la
  // forme est comparée ici à celle qui arrête la campagne.
  it("are read as agent-run reads them, on the same malformed readings", () => {
    const readings = [undefined, null, "ok", {}, { ...real, oom: "non" }, { ...real, vmOomKills: -1 }, { ...real, containerOoms: undefined }, { ...real, pressure: undefined }, { ...real, pressure: { ...real["pressure"], fullStallUs: "0" } }, { status: "unmeasured", reason: "", containerOoms: [] }, real];
    for (const memory of readings) {
      const stops = campaignStopProblems([{ path: "run", record: { providedStack: { memory } } }], []).length > 0;
      expect(memoryUsage({ providedStack: { memory } }).state === "unmeasured", JSON.stringify(memory)).toBe(stops);
    }
    // Plus strict qu'agent-run : un relevé qui se contredit.
    for (const change of [{ vmOomKills: 1 }, { containerOoms: ["agent"] }, { oom: true }]) expect(memoryUsage({ providedStack: { memory: { ...real, ...change } } }).state, JSON.stringify(change)).toBe("unmeasured");
  });

  // Relecture Gemini de #346. Vrai relevé, un champ de pressure changé.
  it("are not measured from a reading that is physically impossible", () => {
    for (const change of [{ fullAvg10Max: 1 }, { someAvg10Max: 101 }, { someAvg10Max: 200, fullAvg10Max: 150 }, { someStallUs: 1.5 }, { fullStallUs: 0.5 }, { someStallUs: 1, fullStallUs: 2 }]) {
      expect(memoryUsage({ providedStack: { memory: { ...real, pressure: { ...real["pressure"], ...change } } } }).state, JSON.stringify(change)).toBe("unmeasured");
    }
    expect(memoryUsage({ providedStack: { memory: { ...real, pressure: { someAvg10Max: 100, fullAvg10Max: 100, someStallUs: 5, fullStallUs: 5 } } } })).toEqual({ state: "none" });
  });

  it("are told by the agent or by the loss of the stack, whatever the reading of the memory says", () => {
    const record = JSON.parse(read(`${CLAUDE}/agent-run.json`)) as Line;
    expect(memoryUsage({ ...record, oomKilled: true })).toEqual({ state: "oom", vmOomKills: 0, containers: ["agent"] });
    // Le détail qu'écrit runner/provided-stack/stack.ts.
    const detail = "agent-run-x-application stopped at 2026-12-29T14:30:00Z (out of memory)";
    expect(memoryUsage({ ...record, providedStack: { ...record["providedStack"], lost: true, detail } })).toEqual({ state: "oom", vmOomKills: 0, containers: ["agent-run-x-application"] });
    expect(memoryUsage({ oomKilled: true, providedStack: { memory: { status: "unmeasured", reason: "the VM", containerOoms: [] } } })).toEqual({ state: "oom", containers: ["agent"] });
    expect(memoryUsage({ oomKilled: true })).toEqual({ state: "oom", containers: ["agent"] });
    expect(memoryUsage({ ...record, providedStack: { ...record["providedStack"], lost: true, detail: "x stopped at y" } })).toEqual({ state: "none" });
  });
});
