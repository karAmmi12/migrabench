// La liste des mesures de décembre que la nouvelle campagne exempte (spec 07,
// « Configurations et campagne » ; revue de conception de #310, point 3,
// validée par Karim le 16/12 : quinze mesures, les dix des candidats et les
// cinq références). Elle est produite par scripts/exempted-measures.ts depuis
// results/counted/, jamais tapée.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exemptedMeasuresFile } from "../../scripts/exempted-measures.ts";
import type { CampaignFile } from "../../score/campaign-file.ts";
import { measuredPath } from "../../score/configuration.ts";
import { EXEMPTED_MEASURES_PATH, exemptedMeasures } from "../../score/freeze.ts";
import { measureFileDigests } from "../../score/freeze-git.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";

const AS_IS = "results/campaigns/20261211-fcd6236-as-is.json";
const text = (path: string) => readFileSync(join(ROOT, path), "utf8");
const asIs = JSON.parse(text(AS_IS)) as CampaignFile;

describe("the digests of the files of a measure", () => {
  it("are the sha256 of each file of its folder", () => {
    const path = asIs.references[0]!;
    expect(measureFileDigests(ROOT, path)).toEqual({
      "measure.json": cited(sha256(readFileSync(join(ROOT, path, "measure.json")))),
      "oracle.json": cited(sha256(readFileSync(join(ROOT, path, "oracle.json")))),
    });
  });

  it("are missing for a folder that does not exist", () => {
    expect(measureFileDigests(ROOT, "results/counted/none")).toBeUndefined();
  });
});

describe("the list of the exempted measures", () => {
  const produced = exemptedMeasuresFile(ROOT, AS_IS);

  it("lists the ten measures of the runs and the five references of the AS-IS campaign, at fcd6236", () => {
    expect(produced.campaign).toEqual({ file: AS_IS, digest: cited(sha256(text(AS_IS))) });
    expect(produced.measures).toHaveLength(10);
    expect(produced.references.map(({ path }) => path)).toEqual(asIs.references);
    for (const { path } of [...produced.measures, ...produced.references]) expect(path).toMatch(/^results\/counted\/20261211T\d{6}Z-fcd6236-/);
    expect(produced.measures.map(({ path }) => path.replace(/^results\/counted\/20261211T\d{6}Z-fcd6236-/, "").replace(/-candidate-ci.*$/, "")).toSorted()).toEqual(
      ["claude-code", "antigravity-cli"].flatMap((tool) => [1, 2, 3, 4, 5].map((n) => `${tool}-without-framing-run-0${n}`)).toSorted(),
    );
  });

  it("is the versioned file, which the score accepts", () => {
    expect(JSON.parse(text(EXEMPTED_MEASURES_PATH))).toEqual(produced);
    const runs = ["claude-code-without-framing", "antigravity-cli-without-framing"].flatMap((id) => (JSON.parse(text(`results/configurations/${id}.json`)) as { runs: string[] }).runs.map(measuredPath));
    expect(exemptedMeasures(JSON.parse(text(EXEMPTED_MEASURES_PATH)), { path: AS_IS, text: text(AS_IS), runs }).map(({ measures }) => measures.length)).toEqual([10, 5]);
  });
});
