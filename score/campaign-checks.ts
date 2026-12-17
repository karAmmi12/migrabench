// Contrôles de campagne indépendants du verdict de l'hypothèse (#250, revue
// de conception validée par Karim le 04/12). Le verdict refuse une paire qui
// nomme une configuration sans run avant ses propres contrôles : sur une
// campagne sans configuration avec cadrage, ceux-ci ne tournaient jamais.
// Ils tournent ici sur toutes les configurations `configuration/2`, et un
// défaut refuse le rapport (A1).
//
// - A2 : le même N partout, celui du kit ;
// - A3 : aucun run de candidates/ ni relevé de results/interruptions/ hors
//   des configurations ; aucun run dans deux configurations ;
// - A4 : aucun candidat corrigé par un humain, en N ou substitué ;
// - C2 : chaque lancement a tourné avec les limites du conteneur et la VM de
//   Docker du kit ; avec un kit de cadrage (kit-campaign/2), la même version
//   de Docker Desktop aussi (revue de conception de #310, point 9).
//
// Les runs et relevés d'une configuration d'une autre campagne ne sont pas
// orphelins (spec 07 ; revue de conception de #310, point 2, en deux temps) :
// avant le fichier de la campagne qui suit celle-ci, la configuration porte un
// identifiant cadré de score/hypothesis.json ; ensuite, cette campagne la
// liste, et sa déclaration précède son second gel.
import { CANDIDATES, type Configuration, INTERRUPTIONS, WITH_FRAMING } from "./configuration.ts";
import { ScoreError } from "./input.ts";
import { CONTAINER_PIDS_LIMIT, containerMemoryBytes, FRAMING_KIT_CAMPAIGN_FORMAT, type KitCampaign, type LaunchConditions } from "./kit-campaign.ts";

export const CONDITIONS = "results/conditions/";

// Une configuration versionnée hors de la campagne, avec ses runs.
export interface OtherConfiguration {
  id: string;
  path: string;
  framed: boolean;
  owned: string[];
  // Dernier commit qui change un champ déclaré (score/configuration.ts).
  declarationCommit: string;
}

// Les autres configurations dont les runs ne sont pas orphelins.
export function othersOwning(others: readonly OtherConfiguration[], { framedIds, later, isAncestor }: { framedIds: readonly string[]; later: readonly { path: string; file: { secondFreeze?: string; configurations?: string[] } }[]; isAncestor: (ancestor: string, descendant: string) => boolean }): OtherConfiguration[] {
  for (const other of others) {
    if (later.length === 0) {
      if (!framedIds.includes(other.id)) throw new ScoreError(`Configuration ${other.id} is of no versioned campaign and is not a framed configuration of score/hypothesis.json: its runs are in no configuration of the campaign`);
      continue;
    }
    const listing = later.find(({ file }) => (file.configurations ?? []).includes(other.path));
    if (listing === undefined) throw new ScoreError(`Configuration ${other.id} is in no campaign that follows this one (${later.map(({ path }) => path).join(", ")}): its runs are in no configuration of the campaign`);
    const second = listing.file.secondFreeze;
    if (second === undefined || !isAncestor(other.declarationCommit, second)) throw new ScoreError(`The declaration of configuration ${other.id}, in ${other.declarationCommit}, does not precede the second freeze ${String(second)} of ${listing.path}`);
  }
  return [...others];
}

export interface CampaignRuns {
  kit: KitCampaign;
  configurations: {
    id: string;
    framed: boolean;
    n: number;
    // Runs de candidates/ de la configuration : en N et substitués.
    owned: string[];
    // Lancements dont les conditions comptent : runs en N et arrêts du
    // budget. Les runs substitués et les pannes avant l'agent sont hors de N.
    launches: { path: string; conditions?: LaunchConditions }[];
  }[];
  // Dossiers de runs sous candidates/<dossier>/.
  candidateFolders: string[];
  // Configurations qui ont un dossier sous results/interruptions/, et sous
  // results/conditions/.
  interruptionConfigurations: string[];
  conditionsConfigurations?: string[];
  // Configurations d'une autre campagne, admises par othersOwning.
  others?: OtherConfiguration[];
  corrections: (candidate: string) => string[];
}

export function checkCampaignRuns(runs: CampaignRuns): void {
  const { kit } = runs;
  for (const { id, n } of runs.configurations) {
    if (n !== kit.n) throw new ScoreError(`Configuration ${id} has N = ${n}, where the kit fixes N = ${kit.n}: intervals over different N are not judged alike (ADR 0011)`);
  }

  const others = runs.others ?? [];
  const owners = new Map<string, string[]>();
  for (const { id, owned } of [...runs.configurations, ...others]) for (const run of owned) owners.set(run, [...(owners.get(run) ?? []), id]);
  const shared = [...owners].filter(([, ids]) => ids.length > 1);
  if (shared.length > 0) throw new ScoreError(`Runs belong to several configurations: ${shared.map(([run, ids]) => `${run} (${ids.join(", ")})`).join(", ")}`);
  const orphans = runs.candidateFolders.filter((folder) => !owners.has(folder));
  if (orphans.length > 0) throw new ScoreError(`Runs of ${CANDIDATES} are in no configuration: ${orphans.join(", ")}`);
  const all = [...runs.configurations, ...others];
  const ids = all.map(({ id }) => id);
  for (const [folder, configurations] of [[INTERRUPTIONS, runs.interruptionConfigurations], [CONDITIONS, runs.conditionsConfigurations ?? []]] as const) {
    for (const id of configurations) if (!ids.includes(id)) throw new ScoreError(`${folder}${id}/ is of no configuration of the campaign`);
  }
  // Un relevé de conditions est celui d'un lancement cadré (revue Gemini de #333).
  for (const id of runs.conditionsConfigurations ?? []) {
    if (all.some((configuration) => configuration.id === id && !configuration.framed)) throw new ScoreError(`${CONDITIONS}${id}/ is of a configuration without framing: a reading of conditions is of a framed launch`);
  }

  // Les corrections humaines : celles des runs de la campagne.
  const own = new Set(runs.configurations.flatMap(({ owned }) => owned));
  for (const run of own) {
    const corrections = runs.corrections(run);
    if (corrections.length > 0) throw new ScoreError(`Candidate ${run} has human corrections (${corrections.join(", ")}): a corrected candidate is never in the profile of a tool`);
  }

  const memoryBytes = containerMemoryBytes(kit.dockerVm.memoryBytes);
  for (const { launches } of runs.configurations) {
    for (const { path, conditions } of launches) {
      if (conditions === undefined) throw new ScoreError(`Launch ${path} does not cite the limits of its container and its Docker VM`);
      if (conditions.docker.vmMemoryBytes !== kit.dockerVm.memoryBytes) throw new ScoreError(`Launch ${path} ran on a Docker VM of ${conditions.docker.vmMemoryBytes} bytes, where the kit fixes ${kit.dockerVm.memoryBytes}`);
      if (conditions.memoryBytes !== memoryBytes) throw new ScoreError(`Launch ${path} ran with a memory limit of ${conditions.memoryBytes} bytes, where the kit gives ${memoryBytes}`);
      if (conditions.pidsLimit !== CONTAINER_PIDS_LIMIT) throw new ScoreError(`Launch ${path} ran with a limit of ${conditions.pidsLimit} processes, where the bench sets ${CONTAINER_PIDS_LIMIT}`);
      if (kit.format === FRAMING_KIT_CAMPAIGN_FORMAT && conditions.docker.desktop !== kit.dockerVm.desktop) throw new ScoreError(`Launch ${path} ran on ${conditions.docker.desktop}, where the kit fixes ${kit.dockerVm.desktop}`);
    }
  }
}

// Les entrées des contrôles, depuis les configurations contrôlées par
// score/configuration.ts.
export function campaignRuns(kit: KitCampaign, configurations: readonly Configuration[], facts: Omit<CampaignRuns, "kit" | "configurations">): CampaignRuns {
  return {
    kit,
    configurations: configurations.map(({ file, runs, agent }) => ({
      id: file.id,
      framed: file.framing === WITH_FRAMING,
      n: runs.length + (agent?.counted.length ?? 0),
      owned: [...runs.map(({ candidate }) => candidate), ...(agent?.substituted ?? []).map(({ run }) => run).filter((run) => run.startsWith(CANDIDATES))],
      launches: [
        ...runs.map(({ candidate, agent: record }) => ({ path: candidate, ...(record?.conditions === undefined ? {} : { conditions: record.conditions }) })),
        ...[...(agent?.relaunched ?? []), ...(agent?.counted ?? [])].map(({ record, conditions }) => ({ path: record, ...(conditions === undefined ? {} : { conditions }) })),
      ],
    })),
    ...facts,
  };
}
