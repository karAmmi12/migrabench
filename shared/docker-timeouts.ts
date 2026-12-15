// Délai de chaque commande docker du banc (#118) : un démon Docker qui ne
// répond plus ne doit jamais bloquer le banc. spawnCommand (shared/process.ts)
// l'applique à tout appel à `docker` ; au-delà, la commande est tuée et rejette
// avec DockerUnresponsive, une panne du banc (règle 7) : la mesure s'arrête,
// invalide, cause `docker-unresponsive`.
//
// Sauf pour les commandes dont la durée dépend d'un autre que le démon
// (option `daemonCheck`) : la sonde des ressources, qu'un candidat peut figer
// (`docker exec` dans son conteneur), la lecture de l'API interne (le legacy,
// que le candidat peut charger) et `compose logs candidate` (ses sorties). Au
// délai, le banc interroge le démon seul : muet, même cause ; sinon la
// commande échoue comme une commande ordinaire. Sans cela, le candidat
// fabriquerait une mesure invalide (règle 7).
//
// Valeurs déclarées, pas des mesures : larges, elles ne servent qu'à borner un
// démon muet. Là où la durée dépend du candidat (conteneur de la construction
// ou d'une porte), le délai du candidat vient avant, et celui-ci n'est qu'un
// dernier recours. Objet modifiable : les tests le raccourcissent.
export const DOCKER_TIMEOUTS = {
  // Toute commande sans délai propre : inspect, rm, kill, exec, info, compose.
  command: 120_000,
  // `docker compose up --wait` : attente de la santé de la pile.
  stackUp: 5 * 60_000,
  // Construction d'une image du banc.
  imageBuild: 10 * 60_000,
  // Sonde réseau et réponses HTTP jouées dans un conteneur de la pile fournie
  // (#311) : vingt contrôles, dont deux tunnels de 20 s au plus.
  stackProbe: 5 * 60_000,
  // `docker compose logs`, dont la durée croît avec la taille des sorties.
  logs: 5 * 60_000,
  // Conteneur d'une porte et tirage d'une image, au-delà du plus long délai
  // d'une porte, qui les arrête avant.
  gateContainer: 20 * 60_000,
  // Audit Maven du legacy (scripts/legacy-audit-run.ts), hors mesure.
  legacyBuild: 30 * 60_000,
  // `docker version`, qui interroge le démon seul.
  daemonCheck: 30_000,
  // Délai entre SIGTERM, qui laisse le client `docker` s'arrêter avec ses
  // extensions, et SIGKILL.
  killGrace: 2_000,
};

// Longueur maximale de la commande citée dans la preuve.
const CITED_COMMAND = 200;

export function citedCommand(args: readonly string[]): string {
  const command = `docker ${args.join(" ")}`.replace(/\s+/g, " ");
  return command.length > CITED_COMMAND ? `${command.slice(0, CITED_COMMAND)}…` : command;
}

export class DockerUnresponsive extends Error {
  constructor(args: readonly string[], timeoutMs: number) {
    super(`Docker did not answer within ${timeoutMs} ms, the bench killed the command: ${citedCommand(args)}`);
    this.name = "DockerUnresponsive";
  }
}
