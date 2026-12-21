// Description de la pile fournie à l'agent d'un run cadré (#311, spec 07,
// « La pile fournie ») : les noms de ses deux services sur le réseau du run
// et ses valeurs propres (date figée, jeton et sel de l'archivage, comptes),
// toutes différentes de celles de la mesure. Versionnée sous
// prompts/framing/, hachée dans `framingKit`.
//
// Ce dossier (runner/provided-stack/) est le code qui construit et lance la
// pile : il ne lit jamais les valeurs de la mesure (`.env`,
// `.dev-archive-salt`, `ARCHIVE_SALT`). Seule la sonde des valeurs les lit, et
// elle n'est pas importée d'ici (revue de conception de #311, cas 5).
import { parseUsers, type User } from "../../scripts/users.ts";

export const PROVIDED_STACK_FILE = "prompts/framing/provided-stack.json";
export const PROVIDED_STACK_FORMAT = "provided-stack/1";

export interface ProvidedStack {
  // Noms des services sur le réseau du run, et seuls noms qui y répondent.
  services: { application: string; archive: string };
  // Horloge figée du legacy de la pile (aaaa-mm-jj).
  frozenDate: string;
  archiveToken: string;
  archiveSalt: string;
  users: User[];
  // Limites de chaque conteneur, fixées sur un relevé et figées à G2
  // (fixtures/provided-stack/memory.json).
  limits: { application: ServiceLimits; archive: ServiceLimits };
}

export interface ServiceLimits {
  memoryBytes: number;
  cpus: number;
}

const FIELDS = ["format", "services", "frozenDate", "archiveToken", "archiveSalt", "users", "limits"];
// Noms de la pile de mesure (docker-compose.yml) : un nom repris rendrait
// ambigu le test des deux piles par nom.
const MEASURE_NAMES = ["legacy", "legacy-internal-api", "archive", "browser", "gateway"];

export function parseProvidedStack(text: string): ProvidedStack {
  const json = JSON.parse(text) as Record<string, unknown>;
  const unknown = Object.keys(json).find((key) => !FIELDS.includes(key));
  if (unknown !== undefined) throw new Error(`${PROVIDED_STACK_FILE}: unknown field ${unknown}`);
  if (json["format"] !== PROVIDED_STACK_FORMAT) throw new Error(`${PROVIDED_STACK_FILE}: format must be ${PROVIDED_STACK_FORMAT}`);
  const services = json["services"] as Record<string, unknown> | undefined;
  const names = [services?.["application"], services?.["archive"]];
  if (Object.keys(services ?? {}).length !== 2 || !names.every((name) => typeof name === "string" && /^[a-z][a-z0-9-]*$/.test(name))) {
    throw new Error(`${PROVIDED_STACK_FILE}: services must name the application and the archive`);
  }
  const taken = names.find((name) => MEASURE_NAMES.includes(name as string));
  if (taken !== undefined) throw new Error(`${PROVIDED_STACK_FILE}: ${taken} is a name of the measure stack`);
  if (names[0] === names[1]) throw new Error(`${PROVIDED_STACK_FILE}: the two services need two names`);
  const frozenDate = json["frozenDate"];
  if (typeof frozenDate !== "string" || !isDay(frozenDate)) throw new Error(`${PROVIDED_STACK_FILE}: frozenDate must be a day (yyyy-mm-dd)`);
  for (const field of ["archiveToken", "archiveSalt"]) {
    if (typeof json[field] !== "string" || !/^[0-9a-f]{32,}$/.test(json[field] as string)) throw new Error(`${PROVIDED_STACK_FILE}: ${field} must be at least 32 hexadecimal digits`);
  }
  const users = parseUsers(JSON.stringify(json["users"]));
  for (const role of ["agent", "instructeur"]) {
    if (users.filter((user) => user.role === role).length !== 1) throw new Error(`${PROVIDED_STACK_FILE}: exactly one user must have the role ${role}`);
  }
  if (users.length !== 2) throw new Error(`${PROVIDED_STACK_FILE}: two users, an agent and an instructeur`);
  const limits = json["limits"] as Record<string, Record<string, unknown>> | undefined;
  const service = (name: string): ServiceLimits => {
    const found = limits?.[name];
    const memoryBytes = found?.["memoryBytes"];
    const cpus = found?.["cpus"];
    if (found === undefined || Object.keys(found).length !== 2 || !Number.isSafeInteger(memoryBytes) || (memoryBytes as number) <= 0 || typeof cpus !== "number" || !(cpus > 0)) {
      throw new Error(`${PROVIDED_STACK_FILE}: limits.${name} must give memoryBytes, a positive integer, and cpus, a positive number`);
    }
    return { memoryBytes: memoryBytes as number, cpus };
  };
  if (Object.keys(limits ?? {}).length !== 2) throw new Error(`${PROVIDED_STACK_FILE}: limits must give the application and the archive`);
  return { services: { application: names[0] as string, archive: names[1] as string }, frozenDate, archiveToken: json["archiveToken"] as string, archiveSalt: json["archiveSalt"] as string, users, limits: { application: service("application"), archive: service("archive") } };
}

function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}
