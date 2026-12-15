// Cycle de vie de la pile fournie dans un run cadré (#311, spec 07, « La pile
// fournie », « Cadrage ignoré, pile perdue ») :
// - images vérifiées par leur identifiant, figé à G2 ; aucune n'est
//   construite ici ;
// - conteneurs neufs ; la pile est prête quand ses contrôles de santé, ceux
//   de la mesure adaptés, passent. Sinon refus hors budget : aucun run, et
//   ce qui a démarré est retiré ;
// - après l'agent, un conteneur arrêté ou disparu fait une « pile perdue » :
//   le run est compté, sans relance ;
// - retrait sans échec, et restes d'un lancement tué retrouvés par le label.
import { chmodSync } from "node:fs";
import { containerRuns, PROVIDED_STACK_LABEL, type StackLaunch } from "./containers.ts";
import type { ProvidedStack } from "./description.ts";

// Noms des images de la pile, jamais ceux de la pile de mesure.
export const PROVIDED_IMAGES = { application: "provided-application", archive: "provided-archivage" } as const;

// Comme les contrôles de santé de docker-compose.yml : 60 essais, 2 s d'écart.
const READY_ATTEMPTS = 60;
const READY_INTERVAL_MS = 2000;
// Premier dossier de la copie expurgée (30 dossiers, D-0001 en tête, relevé
// le 15/12).
const READY_DOSSIER = "D-0001";

export interface ContainerState {
  running: boolean;
  oomKilled: boolean;
  finishedAt?: string;
  networks: string[];
}

export interface StackDocker {
  imageId(name: string): Promise<string | undefined>;
  run(args: string[]): Promise<{ code: number; output: string }>;
  exec(container: string, command: string[]): Promise<{ code: number; output: string }>;
  // undefined : le conteneur n'existe pas.
  state(container: string): Promise<ContainerState | undefined>;
  // Sans échec : le conteneur peut ne plus exister.
  remove(container: string): Promise<void>;
  labeled(label: string): Promise<string[]>;
  sleep(ms: number): Promise<void>;
}

export type StackStart = { ok: true; names: string[] } | { ok: false; problem: string; names: string[] };

export async function startStack(docker: StackDocker, stack: ProvidedStack, launch: Omit<StackLaunch, "images">, frozen: StackLaunch["images"]): Promise<StackStart> {
  for (const service of ["application", "archive"] as const) {
    const id = await docker.imageId(PROVIDED_IMAGES[service]);
    if (id === undefined) return { ok: false, problem: `Image ${PROVIDED_IMAGES[service]} is not built`, names: [] };
    if (id !== frozen[service]) return { ok: false, problem: `Image ${PROVIDED_IMAGES[service]} is ${id}, not the frozen ${frozen[service]}`, names: [] };
  }
  const runs = containerRuns(stack, { ...launch, images: frozen });
  const names = runs.map((run) => run.name);
  const refuse = async (problem: string): Promise<StackStart> => {
    await removeStack(docker, names);
    return { ok: false, problem, names };
  };
  for (const run of runs) {
    const result = await docker.run(run.args);
    if (result.code !== 0) return refuse(`docker run of ${run.name} failed (${result.code})`);
  }
  const [application, archive] = names as [string, string];
  for (let attempt = 1; attempt <= READY_ATTEMPTS; attempt++) {
    // Les deux à chaque essai : le second ne dépend pas du premier.
    const ready = [await applicationReady(docker, application), await archiveReady(docker, archive)];
    if (ready.every(Boolean)) return { ok: true, names };
    if (attempt < READY_ATTEMPTS) await docker.sleep(READY_INTERVAL_MS);
  }
  return refuse(`The provided stack is not ready after ${READY_ATTEMPTS} attempts, ${READY_INTERVAL_MS / 1000} s apart`);
}

// Prête quand l'application exige l'authentification (401) et que l'API
// interne rend un dossier de la copie (200).
async function applicationReady(docker: StackDocker, container: string): Promise<boolean> {
  const script = `curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/ | grep -q 401 && curl -s -o /dev/null -w '%{http_code}' http://localhost:8081/api/dossiers/${READY_DOSSIER} | grep -q 200`;
  return (await docker.exec(container, ["sh", "-c", script])).code === 0;
}

// Prête quand le service refuse une requête sans jeton (403).
async function archiveReady(docker: StackDocker, container: string): Promise<boolean> {
  const script = "fetch('http://localhost:8090/accuse-de-remise').then((r) => process.exit(r.status === 403 ? 0 : 1), () => process.exit(1))";
  return (await docker.exec(container, ["node", "-e", script])).code === 0;
}

// Le dossier de l'hôte qui reçoit le journal d'accès : le service
// d'archivage y écrit sous l'utilisateur `node` de son image, dont l'uid
// diffère de celui de l'hôte sous Linux (CI de #330). Docker Desktop, sur
// macOS, ne fait pas respecter ces droits. Seuls les conteneurs de la pile
// montent ce dossier.
export function prepareLogDir(dir: string): void {
  chmodSync(dir, 0o777);
}

export async function stackLost(docker: StackDocker, names: readonly string[]): Promise<{ lost: false } | { lost: true; detail: string }> {
  for (const name of names) {
    const state = await docker.state(name);
    if (state === undefined) return { lost: true, detail: `${name} is gone` };
    if (!state.running) return { lost: true, detail: `${name} stopped at ${state.finishedAt ?? "an unknown time"}${state.oomKilled ? " (out of memory)" : ""}` };
  }
  return { lost: false };
}

export async function removeStack(docker: StackDocker, names: readonly string[]): Promise<void> {
  for (const name of names) await docker.remove(name);
}

export async function leftovers(docker: StackDocker): Promise<string[]> {
  return docker.labeled(PROVIDED_STACK_LABEL);
}
