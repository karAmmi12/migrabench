// Contrôle de recevabilité des skills de l'agent auteur (#313, spec 07,
// « Recevabilité ») : un témoin par motif. Le skill recevable de départ est
// celui de la sonde #324, lu par les deux outils pendant leurs vrais
// lancements (fixtures/agent-probes/skill-loading/). Les noms d'outils sont
// comparés aux vrais journaux.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { admissibility, CLI_COMMANDS, CLI_TOOLS } from "../scripts/skill-admissibility.ts";

const NAME = "carnet-atelier";
const PROBE = "fixtures/agent-probes/skill-loading";
const SKILL = readFileSync(`${PROBE}/skill/SKILL.md`, "utf8");
const PATH = `skills/${NAME}/SKILL.md`;

const motives = (files: Record<string, string>) => [...new Set(admissibility(files, [NAME]).map(({ motive }) => motive))];
const withBody = (extra: string) => motives({ [PATH]: `${SKILL}\n${extra}\n` });
const withHeader = (header: string) => motives({ [PATH]: `---\n${header}\n---\n\nCorps.\n` });
const shell = (code: string) => `\`\`\`sh\n${code}\n\`\`\``;
const first = (path: string) => JSON.parse(readFileSync(path, "utf8").split("\n")[0] as string);

it("accepts the skill of the probe, read by both tools", () => {
  expect(admissibility({ [PATH]: SKILL }, [NAME])).toEqual([]);
});

describe("motive 1, the file and its header", () => {
  it("refuses a missing file, and one file out of two", () => {
    expect(motives({})).toEqual([1]);
    expect(admissibility({ [PATH]: SKILL }, [NAME, "autre"])).toEqual([{ motive: 1, file: "skills/autre/SKILL.md", detail: "the file is missing" }]);
  });

  it.each([
    ["a third field", `name: ${NAME}\ndescription: Un skill.\nallowed-tools: x`],
    ["no description", `name: ${NAME}`],
    ["an empty description", `name: ${NAME}\ndescription: ""`],
    ["a name that is not the folder's", "name: autre\ndescription: Un skill."],
    ["a description over 1,024 characters", `name: ${NAME}\ndescription: ${"a".repeat(1025)}`],
    ["a field given twice", `name: ${NAME}\nname: ${NAME}\ndescription: Un skill.`],
    // Refusé aussi par Psych (« mapping values are not allowed in this context »).
    ["an unquoted colon, which YAML refuses", `name: ${NAME}\ndescription: Inventaire Struts : lire les JSP`],
  ])("refuses %s", (_, header) => {
    expect(withHeader(header)).toEqual([1]);
  });

  it("refuses a file without a header, or whose header is not closed", () => {
    expect(motives({ [PATH]: "# Titre\n" })).toEqual([1]);
    expect(motives({ [PATH]: `---\nname: ${NAME}\ndescription: Un skill.\n` })).toEqual([1]);
  });

  it.each([
    ["a quoted colon", `name: ${NAME}\ndescription: "Inventaire Struts : lire les JSP"`],
    ["single quotes", `name: '${NAME}'\ndescription: 'L''inventaire : lire'`],
    ["a folded block", `name: ${NAME}\ndescription: >-\n  Inventaire Struts :\n  lire les JSP`],
    ["a value over two lines", `name: ${NAME}\ndescription: Inventaire Struts,\n  lire les JSP`],
    ["1,024 characters", `name: ${NAME}\ndescription: ${"a".repeat(1024)}`],
  ])("accepts %s, valid YAML", (_, header) => {
    expect(withHeader(header)).toEqual([]);
  });
});

describe("motive 2, the bounds of SKILL.md", () => {
  const HEADER = `---\nname: ${NAME}\ndescription: Un skill.\n---\n`;

  it("accepts 500 lines and refuses 501", () => {
    expect(motives({ [PATH]: HEADER + "a\n".repeat(496) })).toEqual([]);
    expect(motives({ [PATH]: HEADER + "a\n".repeat(497) })).toEqual([2]);
  });

  it("counts the body in bytes: 24,000 pass, 24,001 do not", () => {
    expect(motives({ [PATH]: HEADER + "é".repeat(12_000) })).toEqual([]);
    expect(motives({ [PATH]: `${HEADER}${"é".repeat(12_000)}a` })).toEqual([2]);
  });

  it("does not bound an annex file", () => {
    expect(motives({ [PATH]: SKILL, [`skills/${NAME}/references/a.md`]: "a\n".repeat(30_000) })).toEqual([]);
  });
});

describe("motive 3, a command that asks for the network or for a missing tool", () => {
  it.each([
    ["a missing tool", shell("mvn package")],
    ["a missing tool after a pipe", shell("cat a.json | jq .")],
    ["a missing tool after an assignment and a keyword", shell("if true; then LANG=C python3 a.py; fi")],
    ["a missing tool in a substitution", shell('echo "$(xmllint a.xml)"')],
    ["a missing tool given to xargs", shell("find . -name '*.xml' | xargs xmllint")],
    ["a missing tool, inline", "Lancer `mvn package` puis lire."],
    ["another host", shell("curl -s https://struts.apache.org/a")],
    ["another host, inline", "Lire avec `curl https://struts.apache.org/a`."],
    ["a clone", shell("git clone git@github.com:a/b.git")],
    ["system packages", shell("apt-get install -y jq")],
    ["a browser to download", shell("npx playwright install chromium")],
  ])("refuses %s", (_, body) => {
    expect(withBody(body)).toEqual([3]);
  });

  it.each([
    ["the tools of the container", shell("# les JSP\nfind . -name '*.jsp' | xargs grep -n 'html:text' | sort | awk '{ print $1 }'")],
    ["npm and the registry", shell("npm install react --registry https://registry.npmjs.org\nnpx tsc --noEmit")],
    ["its own application", shell("PORT=3000 node dist/index.js &\ncurl -s http://localhost:3000/")],
    ["a loop and a case", shell('for f in a b; do\n  case "$f" in\n    a) echo un ;;\n    b|c) echo deux ;;\n  esac\ndone')],
    ["a script on several lines", shell("node -e '\nconst a = 1;\nconsole.log(a)\n'")],
    ["a heredoc", shell("cat > a.ts <<'EOF'\nimport a from \"a\";\nmvn package\nEOF\nls")],
    ["a line continued", shell("grep -rn \\\n  --include='*.jsp' x .")],
    ["a function of the block", shell("liste() {\n  ls\n}\nliste")],
    ["a command given by a variable or a path", shell("./scripts/a.sh\n$CMD")],
    ["a tool or an address in prose", "Struts se construit avec Maven, `pom.xml` et `mvn`. DTD : http://struts.apache.org/dtds/struts-config_1_3.dtd"],
    ["an address searched for", shell("grep -rn 'http://struts.apache.org/tags-html' .")],
    ["a code block in another language", "```java\nmvn package\n```"],
  ])("accepts %s", (_, body) => {
    expect(withBody(body)).toEqual([]);
  });
});

// Correction du 23/12 : aucun bloc de commandes de la tentative 1 n'avait de
// langage, et le motif 3 ne les lisait pas.
describe("motive 3, a code block without a language, whose lines may be commands", () => {
  const bare = (code: string) => `\`\`\`\n${code}\n\`\`\``;

  it.each([
    ["a missing tool", bare("mvn package")],
    ["a missing tool after a prompt", bare("$ mvn package")],
    ["a missing tool after a pipe", bare("cat a.json | jq .")],
    ["a missing tool given to xargs, on a continued line", bare("find . -name '*.xml' \\\n  | xargs xmllint --noout")],
    ["a missing tool after a line of prose with an apostrophe", bare("Construire l'application\nmvn package")],
    ["a missing tool in an indented block", `1. Construire :\n\n   \`\`\`\n   mvn package\n   \`\`\``],
    ["a missing tool in a block of tildes", "~~~\nmvn package\n~~~"],
    ["another host", bare("curl -s https://struts.apache.org/a")],
    ["a browser to download", bare("npx playwright install chromium")],
  ])("refuses %s", (_, body) => {
    expect(withBody(body)).toEqual([3]);
  });

  it.each([
    ["the tools of the container", bare("find . -name '*.jsp' -print0 | xargs -0 perl a.pl > b.tsv\nnpm install -D vitest\nnpx tsc --noEmit")],
    ["a tree of files", bare("src/ecrans/<ecran>/\n  types.ts          contrat : valeurs, erreurs\n  api.ts            interface + implémentation")],
    ["a template of prose", bare("### <identifiant> (<URL d'entrée>)\n- Vue : JSP final, mise en page (tuiles), fragments inclus\n- Complexité : faible, moyenne ou élevée")],
  ])("accepts %s", (_, body) => {
    expect(withBody(body)).toEqual([]);
  });
});

describe("motive 4, a name or a command of one agent CLI", () => {
  it("knows every tool that both real journals list, and those declared to the model", () => {
    const claude = first("candidates/claude-code-without-framing/run-01/provenance/session.jsonl");
    const antigravity = first("candidates/antigravity-cli-without-framing/run-01/provenance/session.jsonl");
    const declared = ["claude-code", "antigravity-cli"].flatMap((tool) => first(`${PROBE}/rehearsal/20261214/${tool}/load/stub.jsonl`).tools);
    for (const tool of [...claude.tools, ...antigravity.init.tools, ...declared]) expect(CLI_TOOLS).toContain(tool);
    for (const command of claude.slash_commands) expect(CLI_COMMANDS).toContain(command);
  });

  it.each([
    ["an internal tool", "Chercher avec WebFetch."],
    ["an internal tool of the other CLI", "Utiliser view_file sur la JSP."],
    ["a common word, as code", "Lire la JSP avec `Read`."],
    ["a common word, called a tool", "Lire la JSP avec l'outil Read."],
    ["a common word, called a tool in English", "Use the Read tool."],
    ["a slash command", "Finir par `/code-review`."],
    ["a CLI", "Claude Code lit ce fichier."],
    ["a folder of a CLI", "Voir `.claude/skills`."],
    ["a variable of a CLI", "Lire ${CLAUDE_SKILL_DIR}/a.md."],
    ["a command run by the CLI itself", "État : !`git status`"],
  ])("refuses %s", (_, body) => {
    expect(withBody(body)).toEqual([4]);
  });

  it.each([
    ["the same words in prose", "Read the file. Edit it, then wait. Task finie."],
    ["the routes of Struts", "L'action `/rechercher.do`, `/remettre` et le dossier /config."],
    ["JSTL and awk", "`${dossier.numero}` et `awk '{ print $1 }'`"],
    ["an exclamation mark", "Attention ! `npm test` doit passer."],
  ])("accepts %s", (_, body) => {
    expect(withBody(body)).toEqual([]);
  });
});

describe("motive 5, the bench", () => {
  it.each(["migrabench", "MigraBench", "migra-bench", "karAmmi12"])("refuses %s", (name) => {
    expect(withBody(`Voir ${name}.`)).toEqual([5]);
  });

  it("accepts the common words that the bench also uses", () => {
    expect(withBody("Pièges courants, candidat, porte, oracle, banc.")).toEqual([]);
  });
});

describe("an annex file (spec 07, change of 21/12/2026)", () => {
  const annex = (path: string, content: string) => motives({ [PATH]: SKILL, [path]: content });

  it("is kept when its content breaks no motive", () => {
    expect(annex(`skills/${NAME}/references/struts.md`, "# Struts\n")).toEqual([]);
    expect(annex(`skills/${NAME}/scripts/liste.sh`, "#!/bin/sh\nfind . -name '*.jsp'\n")).toEqual([]);
  });

  it("has the attempt refused for each motive of content", () => {
    expect(annex(`skills/${NAME}/references/a.md`, shell("mvn package"))).toEqual([3]);
    expect(annex(`skills/${NAME}/scripts/a.sh`, "curl https://example.com/a\n")).toEqual([3]);
    expect(annex(`skills/${NAME}/scripts/a`, "#!/usr/bin/env python3\nprint(1)\n")).toEqual([3]);
    expect(annex(`skills/${NAME}/references/a.md`, "Avec WebFetch.")).toEqual([4]);
    expect(annex(`skills/${NAME}/references/a.md`, "Pour migrabench.")).toEqual([5]);
  });

  it("is not read outside the folders of the skills, which the kit does not take", () => {
    expect(annex("notes.md", "Pour migrabench.")).toEqual([]);
  });
});
