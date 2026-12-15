// Conteneurs de la pile fournie (#311, spec 07, « Séparation, garantie et
// vérifiée ») : neufs à chaque run, sur le seul réseau `--internal` du run,
// sans port publié ni politique de redémarrage. Chaque valeur passe en
// `NOM=valeur` : jamais `--env-file`, jamais `-e NOM` seul, qui reprendrait la
// variable du shell. Le journal d'accès est monté depuis l'hôte dans ces seuls
// conteneurs, hors de portée de l'agent.
import type { ProvidedStack } from "./description.ts";

// Label des conteneurs de la pile : `--recover` et le refus d'un lancement les
// retrouvent par lui. Un label n'est pas visible depuis un autre conteneur.
export const PROVIDED_STACK_LABEL = "org.migrabench.provided-stack";
// Dossier du journal d'accès dans les conteneurs (files/access-log-valve.xml,
// files/log-requests.mjs).
export const ACCESS_LOG_TARGET = "/var/log/acces";

export interface ServiceLimits {
  memoryBytes: number;
  cpus: number;
}

export interface StackLaunch {
  // Nom du conteneur de l'agent : ceux de la pile en dérivent.
  prefix: string;
  network: string;
  // Dossier de l'hôte qui reçoit le journal d'accès.
  logDir: string;
  // Identifiants des images construites.
  images: { application: string; archive: string };
  limits: { application: ServiceLimits; archive: ServiceLimits };
}

export interface ContainerRun {
  name: string;
  args: string[];
}

export function containerRuns(stack: ProvidedStack, launch: StackLaunch): ContainerRun[] {
  const run = (service: "application" | "archive", env: Record<string, string>): ContainerRun => {
    const alias = stack.services[service];
    const name = `${launch.prefix}-${alias}`;
    const limits = launch.limits[service];
    return {
      name,
      args: [
        "run",
        "--detach",
        "--name", name,
        "--network", launch.network,
        "--network-alias", alias,
        "--security-opt", "no-new-privileges",
        "--memory", String(limits.memoryBytes),
        "--cpus", String(limits.cpus),
        "--label", `${PROVIDED_STACK_LABEL}=${launch.prefix}`,
        "--mount", `type=bind,source=${launch.logDir},target=${ACCESS_LOG_TARGET}`,
        ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
        launch.images[service],
      ],
    };
  };
  return [
    run("application", { FROZEN_DATE: stack.frozenDate, ARCHIVE_TOKEN: stack.archiveToken }),
    run("archive", { ARCHIVE_TOKEN: stack.archiveToken, ARCHIVE_SALT: stack.archiveSalt }),
  ];
}
