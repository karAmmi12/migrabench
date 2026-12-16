// Produit prompts/framing/exempted-measures.json (spec 07, « Configurations
// et campagne » ; revue de conception de #310, point 3, validée par Karim le
// 16/12) : les mesures comptées de la campagne AS-IS que la nouvelle campagne
// ne prend pas pour des mesures abandonnées. Les dix mesures des runs de ses
// configurations et ses cinq références, chacune avec le sha256 de chacun de
// ses fichiers, lues dans results/counted/, jamais tapées.
//
// Usage : node scripts/exempted-measures.ts [fichier de campagne]
// (par défaut la campagne AS-IS), qui écrit le fichier.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CampaignFile, ListedMeasure } from "../score/campaign-file.ts";
import { type ConfigurationFile, measuredPath } from "../score/configuration.ts";
import { EXEMPTED_MEASURES_FORMAT, EXEMPTED_MEASURES_PATH, type ExemptedMeasuresFile } from "../score/freeze.ts";
import { measureFileDigests } from "../score/freeze-git.ts";
import { cited, sha256 } from "../shared/digest.ts";
import { ROOT } from "../shared/root.ts";

const COUNTED = "results/counted";
const CONFIGURATIONS = "results/configurations";
export const AS_IS_CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";

export function exemptedMeasuresFile(root: string, campaignPath: string): ExemptedMeasuresFile {
  const text = (path: string) => readFileSync(join(root, path), "utf8");
  const campaignText = text(campaignPath);
  const campaign = JSON.parse(campaignText) as CampaignFile;
  // Les runs des configurations qui nomment cette campagne.
  const runs = new Set(
    readdirSync(join(root, CONFIGURATIONS))
      .map((name) => JSON.parse(text(`${CONFIGURATIONS}/${name}`)) as ConfigurationFile)
      .filter((file) => file.campaign === campaignPath)
      .flatMap((file) => [...file.runs, ...file.substituted].map(measuredPath)),
  );
  const listed = (path: string): ListedMeasure => {
    const files = measureFileDigests(root, path);
    if (files === undefined) throw new Error(`${path} does not exist`);
    return { path, files };
  };
  const measures = readdirSync(join(root, COUNTED))
    .toSorted()
    .map((name) => `${COUNTED}/${name}`)
    .filter((path) => {
      const measure = JSON.parse(text(`${path}/measure.json`)) as { counted?: boolean; candidate: { path: string }; environment: { benchCommit?: string } };
      return measure.counted === true && measure.environment.benchCommit === campaign.benchCommit && runs.has(measure.candidate.path);
    })
    .map(listed);
  return { format: EXEMPTED_MEASURES_FORMAT, campaign: { file: campaignPath, digest: cited(sha256(campaignText)) }, measures, references: campaign.references.map(listed) };
}

if (import.meta.main) {
  const file = exemptedMeasuresFile(ROOT, process.argv[2] ?? AS_IS_CAMPAIGN);
  writeFileSync(join(ROOT, EXEMPTED_MEASURES_PATH), `${JSON.stringify(file, null, 2)}\n`);
  console.log(`${EXEMPTED_MEASURES_PATH}: ${file.measures.length} measures, ${file.references.length} references of ${file.campaign.file}`);
}
