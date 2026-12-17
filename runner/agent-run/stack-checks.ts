// Contrôles d'agent-run sur la pile fournie, avant l'agent (#311, spec 07,
// « Séparation, garantie et vérifiée » ; revue de conception, cas 5 à 9) :
// - les réseaux de chaque conteneur, lus dans Docker : l'agent et la pile sur
//   le seul réseau du run, la passerelle sur lui et le réseau par défaut
//   (décision de Karim du 15/12, cas 8) ;
// - la sonde réseau, depuis l'agent et depuis chaque conteneur de la pile ;
// - la sonde des valeurs, sur ce qui est rapatrié sur l'hôte : environnement
//   (`docker inspect`), fichiers que `docker diff` montre (`docker cp`),
//   réponses HTTP, et /work, `.claude` et `.agents` compris. Le realm annoncé
//   doit être « dossiers ».
// Un contrôle qui n'a rien examiné fait refuser le lancement. Le relevé ne
// contient aucune valeur de la mesure : il dit l'espèce et l'endroit.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { ProvidedStack } from "../provided-stack/description.ts";
import { curlScript, networkChecks, nodeScript, readProbe } from "../provided-stack/network-probe.ts";
import { type Material, type MeasureValues, probeValues } from "./value-probe.ts";

// User-Agent des requêtes de la sonde : le lecteur du journal d'accès de la
// pile les écarte par lui et par l'heure. Il ne nomme pas le banc.
export const PROBE_USER_AGENT = "sonde-de-la-pile";
// Réseau par défaut de Docker, que la passerelle garde pour sortir vers le
// fournisseur.
const DEFAULT_NETWORK = "bridge";
const REALM = "dossiers";
// ROOT.war est déplié par Tomcat au démarrage : son descripteur, lu par
// `docker cp`, prouve que le WAR déplié a été examiné (relecture Gemini de
// #330).
export const EXPANDED_WAR_FILE = "/usr/local/tomcat/webapps/ROOT/WEB-INF/web.xml";

export interface Membership {
  container: string;
  role: "agent" | "stack" | "gateway";
  networks: string[] | undefined;
}

export function membershipProblems(observed: readonly Membership[], network: string): string[] {
  if (observed.length === 0) return ["No container was examined"];
  return observed.flatMap(({ container, role, networks }) => {
    if (networks === undefined) return [`The networks of ${container} cannot be read`];
    const allowed = role === "gateway" ? [network, DEFAULT_NETWORK] : [network];
    const same = networks.length === allowed.length && allowed.every((name) => networks.includes(name));
    return same ? [] : [`${container} is on ${[...networks].sort().join(", ")}, where only ${allowed.join(", ")} ${allowed.length === 1 ? "is" : "are"} allowed`];
  });
}

export interface HttpRequest {
  source: string;
  url: string;
  status: number;
  account: boolean;
}

// Le 401 de la racine, puis la liste, chaque fiche et chaque écran de remise
// en 8080 avec le compte agent de la pile, la liste et chaque dossier de l'API
// en 8081, et la route de l'archivage avec le jeton de la pile (revue de
// conception, cas 7). L'écran de remise est le seul qui affiche le jeton
// d'archivage (relecture Gemini de #330).
export function httpRequests(stack: ProvidedStack, numbers: readonly string[]): HttpRequest[] {
  const at = (port: number, path: string, status = 200, account = true): HttpRequest => ({ source: `http ${port} ${path}`, url: `http://localhost:${port}${path}`, status, account });
  const archive = `http://${stack.services.archive}:8090/accuse-de-remise?jeton=${stack.archiveToken}&numero=${numbers[0] ?? ""}`;
  return [
    at(8080, "/", 401, false),
    at(8080, "/recherche.do"),
    ...numbers.map((number) => at(8080, `/fiche.do?number=${number}`)),
    ...numbers.map((number) => at(8080, `/remise.do?number=${number}`)),
    at(8081, "/api/dossiers"),
    ...numbers.map((number) => at(8081, `/api/dossiers/${number}`)),
    { source: "http 8090 /accuse-de-remise", url: archive, status: 200, account: false },
  ];
}

// Joué dans le conteneur de l'application (image Tomcat, avec curl) : chaque
// réponse, en-têtes compris, après une ligne `@@@ <source>`.
export function httpScript(stack: ProvidedStack, requests: readonly HttpRequest[]): string {
  const agent = stack.users.find((user) => user.role === "agent");
  return [
    "if ! command -v curl >/dev/null; then echo 'UNCHECKED no curl'; exit 0; fi",
    ...requests.map((request) => {
      const account = request.account && agent !== undefined ? ` -u '${agent.username}:${agent.password}'` : "";
      return `echo '@@@ ${request.source}'; curl -s -i --max-time 10 -A '${PROBE_USER_AGENT}'${account} '${request.url}'; echo`;
    }),
  ].join("\n");
}

export function readHttp(output: string, requests: readonly HttpRequest[]): { material: Material[]; problems: string[] } {
  const unchecked = output.split("\n").filter((line) => line.startsWith("UNCHECKED "));
  if (unchecked.length > 0) return { material: [], problems: unchecked };
  const answers = new Map<string, string>();
  for (const part of output.split(/^@@@ /m).slice(1)) {
    const end = part.indexOf("\n");
    answers.set(part.slice(0, end), part.slice(end + 1));
  }
  const material: Material[] = [];
  const problems: string[] = [];
  for (const request of requests) {
    const answer = answers.get(request.source);
    const status = answer === undefined ? undefined : /^HTTP\/[\d.]+ (\d{3})/.exec(answer)?.[1];
    if (answer === undefined || status === undefined) {
      problems.push(`No answer for ${request.source}`);
      continue;
    }
    if (Number(status) !== request.status) problems.push(`${request.source} answered ${status}, not ${request.status}`);
    if (request.status === 401) {
      const realm = /^WWW-Authenticate:\s*Basic realm="([^"]*)"/im.exec(answer)?.[1];
      if (realm !== REALM) problems.push(`The realm announced on 8080 is ${realm === undefined ? "missing" : `"${realm}"`}, not "${REALM}"`);
    }
    material.push({ source: request.source, content: answer });
  }
  return { material, problems };
}

// Les feuilles ajoutées ou changées : un dossier parent marqué « C » par
// `docker diff` contient l'image de base, laissée de côté (cas 6).
export function diffPaths(output: string): string[] {
  const paths = output
    .split("\n")
    .map((line) => /^[AC] (\/.*)$/.exec(line.trim())?.[1])
    .filter((path): path is string => path !== undefined);
  return paths.filter((path) => !paths.some((other) => other.startsWith(`${path}/`))).sort();
}

// Tous les fichiers de /work, dossiers cachés compris.
export function workMaterial(workDir: string): Material[] {
  return readdirSync(workDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return { source: `/work/${relative(workDir, path)}`, content: readFileSync(path) };
    });
}

export interface CheckDocker {
  networks(container: string): Promise<string[] | undefined>;
  env(container: string): Promise<string[] | undefined>;
  diff(container: string): Promise<string | undefined>;
  // Les fichiers sous un chemin d'un conteneur, rapatriés sur l'hôte ;
  // undefined : `docker cp` a échoué, rien n'a été lu.
  copyOut(container: string, path: string): Promise<Material[] | undefined>;
  // Le drapeau Internal d'un réseau ; undefined : il ne se lit pas.
  networkInternal(network: string): Promise<boolean | undefined>;
  exec(container: string, command: string[]): Promise<{ code: number; output: string }>;
}

export interface StackCheckInput {
  docker: CheckDocker;
  stack: ProvidedStack;
  values: MeasureValues;
  names: { application: string; archive: string; gateway: string; agentProbe: string };
  network: string;
  // Numéros des dossiers de la copie.
  dossiers: readonly string[];
  workDir: string;
  // Environnement donné au conteneur de l'agent.
  agentEnv: Readonly<Record<string, string>>;
  // Sortie de la sonde réseau jouée dans un conteneur de l'agent.
  agentProbe: string;
}

export async function checkStack(input: StackCheckInput): Promise<{ problems: string[]; report: string }> {
  const { docker, stack, names } = input;
  const stackNames = [names.application, names.archive];
  const report: string[] = [];
  const problems: string[] = [];
  const note = (what: string, found: readonly string[]) => {
    report.push(`${what}: ${found.length === 0 ? "passed" : found.join("; ")}`);
    problems.push(...found);
  };

  const membership = await Promise.all(
    [
      { container: names.agentProbe, role: "agent" as const },
      ...stackNames.map((container) => ({ container, role: "stack" as const })),
      { container: names.gateway, role: "gateway" as const },
    ].map(async (entry) => ({ ...entry, networks: await docker.networks(entry.container) })),
  );
  note("networks", membershipProblems(membership, input.network));
  const internal = await docker.networkInternal(input.network);
  note("network internal", internal === true ? [] : [internal === undefined ? `The network ${input.network} of the run cannot be inspected` : `The network ${input.network} of the run is not internal`]);

  const checks = networkChecks(stack);
  const probe = (from: string, output: string) => readProbe(output, checks).problems.map((problem) => `Network probe from ${from}: ${problem}`);
  note("network probe from the agent", probe("the agent", input.agentProbe));
  note(`network probe from ${names.application}`, probe(names.application, (await docker.exec(names.application, ["sh", "-c", curlScript(checks)])).output));
  note(`network probe from ${names.archive}`, probe(names.archive, (await docker.exec(names.archive, ["node", "-e", nodeScript(checks)])).output));

  const material: Material[] = [{ source: "agent environment", content: Object.entries(input.agentEnv).map(([key, value]) => `${key}=${value}`).join("\n") }];
  const unreadable: string[] = [];
  for (const container of stackNames) {
    const env = await docker.env(container);
    if (env === undefined) unreadable.push(`The environment of ${container} cannot be read`);
    else material.push({ source: `${container} environment`, content: env.join("\n") });
    const diff = await docker.diff(container);
    if (diff === undefined) unreadable.push(`docker diff of ${container} cannot be read`);
    else {
      for (const path of diffPaths(diff)) {
        const copied = await docker.copyOut(container, path);
        if (copied === undefined) unreadable.push(`docker cp of ${container}:${path} cannot be read`);
        else material.push(...copied);
      }
    }
  }
  if (!material.some((item) => item.source === `${names.application}:${EXPANDED_WAR_FILE}`)) unreadable.push(`The expanded WAR of ${names.application} was not read: no ${EXPANDED_WAR_FILE}`);
  const requests = httpRequests(stack, input.dossiers);
  const http = readHttp((await docker.exec(names.application, ["sh", "-c", httpScript(stack, requests)])).output, requests);
  material.push(...http.material, ...workMaterial(input.workDir));
  note("HTTP answers", http.problems);
  note("material", unreadable);

  const values = probeValues(input.values, material);
  if (values.status === "unevaluable") {
    report.push(`values: unevaluable, ${values.reason}`);
    problems.push(`The value probe cannot evaluate: ${values.reason}`);
  } else if (values.status === "found") {
    const found = values.found.map(({ kind, source }) => `A value of the measure is in the provided stack: ${kind} in ${source}`);
    report.push(`values: found in ${values.found.length} places, ${values.examined} examined`, ...found);
    problems.push(...found);
  } else report.push(`values: absent, ${values.examined} examined`);
  return { problems, report: `${report.join("\n")}\n` };
}
