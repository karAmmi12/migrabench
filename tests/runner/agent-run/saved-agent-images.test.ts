// Sauvegarde des images d'agent de décembre (#312, spec 07, « Le contrôle des
// conditions ») : le relevé versionné doit décrire les images des dix runs
// sans cadrage, telles que leurs `provenance/agent-run.json` les citent. Les
// valeurs attendues sont lues dans ces relevés, jamais tapées.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DECEMBER_SAVED_IMAGES_FILE, type RunImage, type SavedImages, savedImageProblems } from "../../../runner/agent-run/saved-images.ts";
import { AGENT_RUN_FORMAT } from "../../../score/configuration.ts";
import { ROOT } from "../../../shared/root.ts";

const CONFIGURATIONS = ["claude-code-without-framing", "antigravity-cli-without-framing"];

function tenRuns(): RunImage[] {
  return CONFIGURATIONS.flatMap((configuration) => {
    const dir = join(ROOT, "candidates", configuration);
    return readdirSync(dir)
      .filter((name) => name.startsWith("run-"))
      .map((run) => {
        const provenance = JSON.parse(readFileSync(join(dir, run, "provenance", "agent-run.json"), "utf8"));
        if (provenance.format !== AGENT_RUN_FORMAT) throw new Error(`${configuration}/${run}: provenance not in format ${AGENT_RUN_FORMAT}`);
        return { run: `${configuration}/${run}`, tool: provenance.tool, toolVersion: provenance.toolVersion, image: provenance.image };
      });
  });
}

const record = (): SavedImages => JSON.parse(readFileSync(join(ROOT, DECEMBER_SAVED_IMAGES_FILE), "utf8"));

describe("saved agent images of December", () => {
  it("reads the ten runs without framing", () => {
    expect(tenRuns()).toHaveLength(10);
  });

  it("describes the images of the ten runs", () => {
    expect(savedImageProblems(record(), tenRuns())).toEqual([]);
  });

  it("gives every archive a sha256 and a size", () => {
    for (const { archive } of record().images) {
      expect(archive.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(archive.bytes).toBeGreaterThan(0);
    }
  });

  // Témoins : le contrôle sait détecter chaque écart.
  it("refuses an image id other than the runs'", () => {
    const changed = record();
    changed.images[0]!.image.id = "sha256:" + "0".repeat(64);
    expect(savedImageProblems(changed, tenRuns())).toHaveLength(5);
  });

  it("refuses a Dockerfile digest other than the runs'", () => {
    const changed = record();
    changed.images[1]!.image.dockerfileDigest = "sha256:" + "0".repeat(64);
    expect(savedImageProblems(changed, tenRuns())).toHaveLength(5);
  });

  it("refuses an image name other than the runs'", () => {
    const changed = record();
    changed.images[1]!.image.name = "migrabench-agent-other";
    expect(savedImageProblems(changed, tenRuns())).toHaveLength(5);
  });

  it("refuses a tool version other than the runs'", () => {
    const changed = record();
    changed.images[0]!.toolVersion = "0.0.0";
    expect(savedImageProblems(changed, tenRuns())).toHaveLength(5);
  });

  it("refuses a run whose tool has no saved image", () => {
    const changed = record();
    changed.images = changed.images.slice(1);
    const problems = savedImageProblems(changed, tenRuns());
    expect(problems).toHaveLength(5);
    for (const problem of problems) expect(problem).toContain("no saved image for claude-code");
  });

  it("refuses a saved image that no run used", () => {
    const changed = record();
    changed.images.push({ ...changed.images[0]!, tool: "codex" });
    expect(savedImageProblems(changed, tenRuns())).toEqual([expect.stringContaining("codex")]);
  });

  // Un contrôle qui n'a rien examiné n'est jamais réussi.
  it("refuses an empty list of runs", () => {
    expect(savedImageProblems(record(), [])).toEqual([expect.stringContaining("no run")]);
  });
});
