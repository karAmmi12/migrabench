// Le fichier de campagne du kit, `prompts/as-is/campaign.json` (spec de
// l'étape 6, « Prompt et kit figés »), et les limites du conteneur de
// l'agent. Écrit avant le premier run compté, jamais changé ensuite : il
// porte le plafond, N et la VM de Docker de la campagne.
//
// VM de Docker (revue de conception de #250, C1 corrigé par Karim le
// 04/12) : sa mémoire est figée à l'octet, avec la version de Docker Desktop
// qui l'a donnée. Cause probable d'un écart selon Karim, non relevée : une
// mise à jour de Docker Desktop, qui changerait de quelques Mo la mémoire
// vue par la VM à réglage égal. La version est relevée pour la nommer.
import { CAMPAIGN_REFERENCES } from "./campaign.ts";
import { ScoreError } from "./input.ts";

export const KIT_CAMPAIGN_FORMAT = "kit-campaign/1";
export const KIT_CAMPAIGN_PATH = "prompts/as-is/campaign.json";

// Limites du conteneur de l'agent (revue de #234) : la mémoire est une part
// fixe de la VM de Docker, le nombre de processus est borné.
export const CONTAINER_MEMORY_SHARE = 0.75;
export const CONTAINER_PIDS_LIMIT = 4096;

export interface DockerVm {
  // MemTotal de `docker info`.
  memoryBytes: number;
  // Plateforme du serveur dans `docker version` (« Docker Desktop 4.55.0
  // (213807) »).
  desktop: string;
}

// Un lancement de la phase D (G4 et G6 de la revue de conception de #237) :
// la k-ième référence, ou le candidat de rang k dans N d'une configuration
// (`runs[k-1]`), pas un nom de dossier, qu'une substitution décale.
export type PhaseDEntry = { reference: number } | { configuration: string; rank: number };

export interface KitCampaign {
  format: typeof KIT_CAMPAIGN_FORMAT;
  ceilingMs: number;
  n: number;
  dockerVm: DockerVm;
  // L'ordre des lancements de la phase D, écrit avant le premier run compté.
  // Seule sa forme est contrôlée ici ; le score ne vérifie pas que les
  // mesures l'ont suivi (G6).
  phaseD: PhaseDEntry[];
}

// Conditions d'un lancement, lues dans son relevé (`container` et `docker`,
// écrits par agent-run).
export interface LaunchConditions {
  memoryBytes: number;
  pidsLimit: number;
  docker: { vmMemoryBytes: number; desktop: string };
}

// Les conditions d'un relevé, ou rien si le relevé ne les cite pas en entier.
export function launchConditions(record: { container?: unknown; docker?: unknown }): LaunchConditions | undefined {
  const container = record.container as { memoryBytes?: unknown; pidsLimit?: unknown } | undefined;
  const docker = record.docker as { vmMemoryBytes?: unknown; desktop?: unknown } | undefined;
  if (typeof container?.memoryBytes !== "number" || typeof container.pidsLimit !== "number") return undefined;
  if (typeof docker?.vmMemoryBytes !== "number" || typeof docker.desktop !== "string") return undefined;
  return { memoryBytes: container.memoryBytes, pidsLimit: container.pidsLimit, docker: { vmMemoryBytes: docker.vmMemoryBytes, desktop: docker.desktop } };
}

export function checkKitCampaign(value: unknown, path: string): KitCampaign {
  const kit = value as Partial<KitCampaign> | null;
  if (kit?.format !== KIT_CAMPAIGN_FORMAT) throw new ScoreError(`${path} is in format ${String(kit?.format)}, where ${KIT_CAMPAIGN_FORMAT} is expected`);
  if (!isPositiveInteger(kit.ceilingMs) || !isPositiveInteger(kit.n)) throw new ScoreError(`${path} gives no ceiling and no N`);
  const vm = kit.dockerVm;
  if (!isPositiveInteger(vm?.memoryBytes) || typeof vm?.desktop !== "string" || vm.desktop === "") throw new ScoreError(`${path} gives no Docker VM: its memory in bytes and the version of Docker Desktop`);
  const phaseD = checkPhaseD(kit.phaseD, kit.n, path);
  return { format: kit.format, ceilingMs: kit.ceilingMs, n: kit.n, dockerVm: { memoryBytes: vm.memoryBytes, desktop: vm.desktop }, phaseD };
}

// Forme de l'ordre de la phase D (G6) : cinq références numérotées de 1 à 5
// dans l'ordre, la première en tête et la dernière en fin ; chaque rang 1..N
// de chaque configuration nommée une fois, dans l'ordre des rangs.
function checkPhaseD(value: unknown, n: number, path: string): PhaseDEntry[] {
  if (!Array.isArray(value) || value.length === 0) throw new ScoreError(`${path} gives no order of phase D`);
  const entries = value.map((entry: unknown): PhaseDEntry => {
    const keys = entry !== null && typeof entry === "object" ? Object.keys(entry).toSorted().join(",") : "";
    const { reference, configuration, rank } = (entry ?? {}) as { reference?: unknown; configuration?: unknown; rank?: unknown };
    if (keys === "reference" && isPositiveInteger(reference)) return { reference };
    if (keys === "configuration,rank" && typeof configuration === "string" && configuration !== "" && isPositiveInteger(rank)) return { configuration, rank };
    throw new ScoreError(`${path} has an entry of phase D that is neither a reference nor a configuration with its rank`);
  });
  const references = entries.flatMap((entry) => ("reference" in entry ? [entry.reference] : []));
  if (references.length !== CAMPAIGN_REFERENCES) throw new ScoreError(`${path} gives ${references.length} references in phase D, where a campaign has ${CAMPAIGN_REFERENCES}`);
  if (references.some((reference, index) => reference !== index + 1)) throw new ScoreError(`${path} numbers the references of phase D ${references.join(", ")}, where they go 1 to ${CAMPAIGN_REFERENCES} in order`);
  if (!("reference" in entries[0]!) || !("reference" in entries.at(-1)!)) throw new ScoreError(`${path} opens and closes phase D with something else than a reference`);
  const ranks = new Map<string, number[]>();
  for (const entry of entries) if ("configuration" in entry) ranks.set(entry.configuration, [...(ranks.get(entry.configuration) ?? []), entry.rank]);
  if (ranks.size === 0) throw new ScoreError(`${path} gives no candidate in phase D`);
  for (const [configuration, list] of ranks) {
    if (list.length !== n || list.some((rank, index) => rank !== index + 1)) throw new ScoreError(`${path} gives ranks ${list.join(", ")} of ${configuration} in phase D, where N is ${n}: each rank once, in order`);
  }
  return entries;
}

export function containerMemoryBytes(vmMemoryBytes: number): number {
  return Math.floor(vmMemoryBytes * CONTAINER_MEMORY_SHARE);
}

// Prérequis d'un run compté : la VM a la mémoire du kit, à l'octet. Le refus
// ne laisse ni relevé ni relance consommée.
export function dockerVmProblem(kit: DockerVm, actual: DockerVm): string | undefined {
  if (actual.memoryBytes === kit.memoryBytes) return undefined;
  const found = `The Docker VM has ${actual.memoryBytes} bytes of memory, where the kit fixes ${kit.memoryBytes}`;
  const fix =
    actual.desktop === kit.desktop
      ? "set the memory of Docker Desktop back to the value of the kit"
      : `${actual.desktop} runs, where the kit was fixed with ${kit.desktop}; an update of Docker Desktop changes the memory its VM sees, install ${kit.desktop} again`;
  return `${found}: ${fix}, then launch again; nothing is recorded`;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
