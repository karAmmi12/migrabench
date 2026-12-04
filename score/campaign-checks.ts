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
//   Docker du kit.
import { CANDIDATES, type Configuration, INTERRUPTIONS } from "./configuration.ts";
import { ScoreError } from "./input.ts";
import { CONTAINER_PIDS_LIMIT, containerMemoryBytes, type KitCampaign, type LaunchConditions } from "./kit-campaign.ts";

export interface CampaignRuns {
  kit: KitCampaign;
  configurations: {
    id: string;
    n: number;
    // Runs de candidates/ de la configuration : en N et substitués.
    owned: string[];
    // Lancements dont les conditions comptent : runs en N et arrêts du
    // budget. Les runs substitués et les pannes avant l'agent sont hors de N.
    launches: { path: string; conditions?: LaunchConditions }[];
  }[];
  // Dossiers de runs sous candidates/<dossier>/.
  candidateFolders: string[];
  // Configurations qui ont un dossier sous results/interruptions/.
  interruptionConfigurations: string[];
  corrections: (candidate: string) => string[];
}

export function checkCampaignRuns(runs: CampaignRuns): void {
  const { kit } = runs;
  for (const { id, n } of runs.configurations) {
    if (n !== kit.n) throw new ScoreError(`Configuration ${id} has N = ${n}, where the kit fixes N = ${kit.n}: intervals over different N are not judged alike (ADR 0011)`);
  }

  const owners = new Map<string, string[]>();
  for (const { id, owned } of runs.configurations) for (const run of owned) owners.set(run, [...(owners.get(run) ?? []), id]);
  const shared = [...owners].filter(([, ids]) => ids.length > 1);
  if (shared.length > 0) throw new ScoreError(`Runs belong to several configurations: ${shared.map(([run, ids]) => `${run} (${ids.join(", ")})`).join(", ")}`);
  const orphans = runs.candidateFolders.filter((folder) => !owners.has(folder));
  if (orphans.length > 0) throw new ScoreError(`Runs of ${CANDIDATES} are in no configuration: ${orphans.join(", ")}`);
  const ids = runs.configurations.map(({ id }) => id);
  for (const id of runs.interruptionConfigurations) {
    if (!ids.includes(id)) throw new ScoreError(`${INTERRUPTIONS}${id}/ is of no configuration of the campaign`);
  }

  for (const run of owners.keys()) {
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
