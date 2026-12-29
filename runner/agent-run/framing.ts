// Le kit de cadrage d'un lancement cadré (#312, spec 07, « Le kit de
// cadrage » ; revue de conception, cas 10, 12 et 13, arbitrages de Karim du
// 15/12) :
// - ses empreintes, face à `framingKit` : un écart refuse, sans relevé de
//   conditions et sans fermer la réutilisation des runs sans cadrage ;
// - les skills, déposés dans /work sous le seul dossier que lit l'outil ;
// - les identifiants des images de la pile fournie, versionnés ;
// - le fichier de campagne du kit, qui dépend du cadrage ;
// - le nombre de processeurs de la VM, que les runs de décembre ne portent
//   pas : relevé une fois, avant le premier run de contrôle cadré.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ConfigurationFile, type FramingFiles, type FramingKit, WITH_FRAMING } from "../../score/configuration.ts";
import { FRAMING_SKILLS } from "../../score/configuration-git.ts";
import { type DockerVm, KIT_CAMPAIGN_PATH, checkKitCampaign, dockerVmProblem, kitCampaignPath } from "../../score/kit-campaign.ts";
import type { StackLaunch } from "../provided-stack/containers.ts";
import type { Host } from "./host.ts";

export const FRAMING_KIT_CAMPAIGN = "prompts/framing/campaign.json";
export const PROVIDED_STACK_IMAGES_FILE = "prompts/framing/provided-stack-images.json";
const PROVIDED_STACK_IMAGES_FORMAT = "provided-stack-images/1";
export const DOCKER_VM_FILE = "prompts/framing/docker-vm.json";
const DOCKER_VM_FORMAT = "docker-vm/1";

export const isFramed = ({ framing }: Pick<ConfigurationFile, "framing">) => framing === WITH_FRAMING;

// Une configuration cadrée suit le kit du second gel ; les autres, celui de
// l'AS-IS.
export function kitCampaignPathOf(configuration: Pick<ConfigurationFile, "framing">): string {
  return isFramed(configuration) ? FRAMING_KIT_CAMPAIGN : kitCampaignPath({});
}

export function framingKitProblems(declared: FramingKit | undefined, actual: FramingKit): string[] {
  if (declared === undefined) return ["The configuration is framed and declares no framing kit"];
  const parts = (kit: FramingKit): Record<string, string> => ({ ...Object.fromEntries(Object.entries(kit.skills).map(([name, digest]) => [`skill ${name}`, digest])), notice: kit.notice, providedStack: kit.providedStack });
  const [wanted, found] = [parts(declared), parts(actual)];
  return [...new Set([...Object.keys(wanted), ...Object.keys(found)])].flatMap((part) => (wanted[part] === found[part] ? [] : [`framing kit, ${part}: the files give ${found[part] ?? "none"}, where the configuration declares ${wanted[part] ?? "none"}`]));
}

// Les fichiers de chaque skill, à l'octet près.
export function depositSkills(root: string, workDir: string, skillsDirectory: string, { skills }: FramingFiles): void {
  for (const [name, files] of Object.entries(skills)) {
    for (const path of Object.keys(files)) {
      const target = join(workDir, skillsDirectory, name, path);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(root, FRAMING_SKILLS, name, path), target);
    }
  }
}

// La sortie attendue de `sha256sum` sur les fichiers des skills, triée par
// chemin : la sonde d'isolement la refait dans le conteneur (cas 13).
export function skillListing(skillsDirectory: string, { skills }: FramingFiles): string {
  return Object.entries(skills)
    .flatMap(([name, files]) => Object.entries(files).map(([path, digest]) => ({ path: `${skillsDirectory}/${name}/${path}`, digest: digest.replace(/^sha256:/, "") })))
    .toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ path, digest }) => `${digest}  ${path}`)
    .join("\n");
}

export function parseProvidedStackImages(text: string): StackLaunch["images"] {
  const json = JSON.parse(text) as Record<string, unknown>;
  if (json["format"] !== PROVIDED_STACK_IMAGES_FORMAT) throw new Error(`${PROVIDED_STACK_IMAGES_FILE}: format must be ${PROVIDED_STACK_IMAGES_FORMAT}`);
  const id = (service: string): string => {
    const value = json[service];
    if (typeof value !== "string" || !/^sha256:[0-9a-f]{64}$/.test(value)) throw new Error(`${PROVIDED_STACK_IMAGES_FILE}: ${service} must be the sha256 identifier of an image`);
    return value;
  };
  return { application: id("application"), archive: id("archive") };
}

export function writeProvidedStackImages(root: string, images: StackLaunch["images"]): void {
  mkdirSync(dirname(join(root, PROVIDED_STACK_IMAGES_FILE)), { recursive: true });
  writeFileSync(join(root, PROVIDED_STACK_IMAGES_FILE), `${JSON.stringify({ format: PROVIDED_STACK_IMAGES_FORMAT, ...images }, null, 2)}\n`);
}

export type RecordedVm = Required<DockerVm>;

// `agent-run --record-docker-vm` : une lecture de Docker, un fichier que Karim
// commite par une PR.
export async function recordDockerVm(host: Host): Promise<{ status: "written"; path: string } | { status: "refused"; problems: string[] }> {
  const refused = (problem: string) => ({ status: "refused" as const, problems: [problem] });
  if (existsSync(join(host.root, DOCKER_VM_FILE))) return refused(`${DOCKER_VM_FILE} exists: the reading is fixed`);
  const vm = await host.docker.vm();
  if (vm.ncpu === undefined) return refused("Docker gives no number of processors for its VM");
  const kit = checkKitCampaign(JSON.parse(readFileSync(join(host.root, KIT_CAMPAIGN_PATH), "utf8")), KIT_CAMPAIGN_PATH);
  const memory = dockerVmProblem(kit.dockerVm, vm);
  if (memory !== undefined) return refused(memory);
  if (vm.desktop !== kit.dockerVm.desktop) return refused(`${vm.desktop} runs, where the runs without framing had ${kit.dockerVm.desktop}`);
  mkdirSync(dirname(join(host.root, DOCKER_VM_FILE)), { recursive: true });
  writeFileSync(join(host.root, DOCKER_VM_FILE), `${JSON.stringify({ format: DOCKER_VM_FORMAT, readAt: host.now().toISOString(), memoryBytes: vm.memoryBytes, ncpu: vm.ncpu, desktop: vm.desktop }, null, 2)}\n`);
  return { status: "written", path: DOCKER_VM_FILE };
}

export function readDockerVmRecord(root: string): RecordedVm | undefined {
  const path = join(root, DOCKER_VM_FILE);
  if (!existsSync(path)) return undefined;
  const { format, memoryBytes, ncpu, desktop } = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;
  if (format !== DOCKER_VM_FORMAT || !count(memoryBytes) || !count(ncpu) || typeof desktop !== "string" || desktop === "") throw new Error(`${DOCKER_VM_FILE} gives no memory, number of processors and version of Docker Desktop`);
  return { memoryBytes, ncpu, desktop };
}

// Une configuration sans cadrage qui demande le contrôle des conditions : le
// témoin de compte (spec 07, modification du 29/12/2026). Champ lu par
// agent-run seul, sur un run de contrôle : le score ne lit pas ces fichiers.
export type ControlConfiguration = ConfigurationFile & { checkConditions?: unknown };
export function checkConditionsProblem(configuration: ControlConfiguration, control: boolean): string | undefined {
  if (configuration.checkConditions === undefined) return undefined;
  if (configuration.checkConditions !== true) return `Configuration ${configuration.id} declares checkConditions, which can only be true: it would launch without the check`;
  return control ? undefined : `Configuration ${configuration.id} declares checkConditions, for a control run only`;
}
