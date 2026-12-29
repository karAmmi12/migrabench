// Sonde d'isolement derrière la passerelle (#236) : le contenu attendu de
// /work est son sixième argument, la notice de la pile fournie comprise
// (#311) ; sans lui, celui de décembre.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { depositSkills, skillListing } from "../../../runner/agent-run/framing.ts";
import { framingFiles } from "../../../score/configuration-git.ts";
import { ROOT } from "../../../shared/root.ts";
import { GATEWAY_ISOLATION_SCRIPT, SKILLS_CHECK } from "../../../runner/agent-run/isolation.ts";

describe("the expected content of /work", () => {
  it("is the sixth argument, and the one of December without it", () => {
    expect(GATEWAY_ISOLATION_SCRIPT).toContain('expected="${6:-brief.md legacy-app }"');
    expect(GATEWAY_ISOLATION_SCRIPT).toContain('if [ "$files" = "$expected" ]; then');
    expect(GATEWAY_ISOLATION_SCRIPT).not.toContain('if [ "$files" = "brief.md legacy-app " ]');
  });
});

// Le morceau de la sonde, joué dans un vrai shell, /work remplacé par un
// dossier temporaire (#312, cas 13).
describe("the check of the skills in /work", () => {
  const files = framingFiles(ROOT);
  const SKILL = ".claude/skills/migration-ecran/SKILL.md";
  const play = (change: (work: string) => void) => {
    const work = mkdtempSync(join(tmpdir(), "mb-skills-"));
    try {
      depositSkills(ROOT, work, ".claude/skills", files);
      change(work);
      const script = `status=0\n${SKILLS_CHECK.replace("/work", work)}exit $status`;
      const { status, stdout } = spawnSync("sh", ["-c", script, "isolation", "", "", "", "", "", "", ".claude", skillListing(".claude/skills", files)], { encoding: "utf8" });
      return { status, said: stdout.split("\n")[0] };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };

  it("is part of the probe", () => {
    expect(GATEWAY_ISOLATION_SCRIPT).toContain(SKILLS_CHECK);
  });

  it("accepts the skills of the kit", () => {
    expect(play(() => {})).toEqual({ status: 0, said: "ok skills:" });
  });

  it.each<[string, (work: string) => void]>([
    ["a skill changed", (work) => appendFileSync(join(work, SKILL), "x")],
    ["a skill missing", (work) => rmSync(join(work, SKILL))],
    ["a file added", (work) => writeFileSync(join(work, ".claude/settings.json"), "{}")],
    ["a link added", (work) => symlinkSync(join(work, SKILL), join(work, ".claude/skills/link"))],
  ])("refuses %s (witness)", (_, change) => {
    expect(play(change)).toEqual({ status: 1, said: "LEAK the skills are not those of the framing kit:" });
  });
});
