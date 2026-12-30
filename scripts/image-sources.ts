// Les sources des images d'une mesure, à un commit (#316, spec 07, « Témoin de
// compte », seconde modification du 30/12/2026).
//
// L'empreinte de contexte d'une mesure (environment.imageContexts) couvre
// presque tout le dépôt : elle ne compare que deux mesures du même commit. Ici,
// la liste est dérivée des contextes de construction, jamais choisie :
// docker-compose.yml, .dockerignore, puis, pour chaque service construit, son
// Dockerfile et chaque source d'un COPY pris dans le contexte. De même pour
// l'image d'exécution du candidat (environment.runtimeImage), dont le contexte
// est lu dans le code qui la construit, runner/candidate-runtime.ts. La
// dérivation refuse toute forme qu'elle ne sait pas lire, au lieu de l'ignorer.
//
// IMAGE_SOURCES est la liste fermée, celle qu'écrit la spec : une dérivation
// qui en donne une autre est une erreur, pas une nouvelle liste.
//
// Une source est comparée par son identifiant d'objet Git : le contenu d'un
// fichier, ou celui de tout un dossier, noms et droits compris.
import { posix } from "node:path";
import { gitOut } from "../score/git.ts";

const COMPOSE = "docker-compose.yml";
const RUNTIME_BUILD = "runner/candidate-runtime.ts";
// Les options d'un cache de BuildKit qui n'y versent aucun fichier : ni `from`
// ni `source`, qui le remplissent depuis une image ou une étape.
const CACHE_OPTIONS = new Set(["type", "id", "target", "sharing"]);

export const IMAGE_SERVICES = ["archive", "legacy"] as const;
export const IMAGE_SOURCES = [
  ".dockerignore",
  "docker-compose.yml",
  "fixtures/archive-service/Dockerfile",
  "fixtures/archive-service/server.ts",
  "fixtures/legacy-app/Dockerfile",
  "fixtures/legacy-app/access-log/access-log-valve.xml",
  "fixtures/legacy-app/access-log/rewrite.config",
  "fixtures/legacy-app/pom.xml",
  "fixtures/legacy-app/src",
  "fixtures/runtime-image/Dockerfile",
  "fixtures/users.json",
  "scripts/generate-tomcat-users.ts",
  "scripts/users.ts",
] as const;

export interface ImageSources {
  commit: string;
  // Identifiant d'objet Git de chaque source, par chemin.
  objects: Record<string, string>;
}

const COMMENT = /^\s*(#.*)?$/;

// Les services construits et leur Dockerfile. Les blocs `build:` seulement,
// dans la seule forme du dépôt : contexte à la racine, dockerfile, labels.
export function builtServices(compose: string): Record<string, string> {
  const refuse = (line: string): never => {
    throw new Error(`${COMPOSE}: cannot derive the image sources from ${JSON.stringify(line.trim())}`);
  };
  const services: Record<string, string> = {};
  const lines = compose.split(/\r?\n/).filter((line) => !COMMENT.test(line));
  let section = "";
  let service = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (/^\S/.test(line)) section = line.replace(/:.*$/, "");
    if (/^\s*["']?(include|extends|build|<<)["']?\s*:/.test(line) && !(section === "services" && line === "    build:")) refuse(line);
    if (section !== "services") continue;
    service = /^ {2}([\w-]+):$/.exec(line)?.[1] ?? service;
    if (line !== "    build:") continue;
    const build: Record<string, string> = {};
    while (/^ {6}/.test(lines[index + 1] ?? "")) {
      index += 1;
      const entry = lines[index]!;
      if (/^ {8}/.test(entry)) {
        if (build["labels"] === undefined) refuse(entry);
        continue;
      }
      const [, key, value] = /^ {6}(context|dockerfile|labels):(?: (\S+))?$/.exec(entry) ?? refuse(entry);
      build[key!] = value ?? "";
    }
    if (service === "" || build["context"] !== "." || !build["dockerfile"]) refuse(`${service}: build`);
    services[service] = posix.normalize(build["dockerfile"]!);
  }
  return services;
}

// Le contexte de l'image d'exécution, dans la seule forme du dépôt : une
// constante, passée telle quelle à un `docker build` sans autre option.
export function runtimeContext(code: string): string {
  const context = /^const RUNTIME_IMAGE_CONTEXT = "([\w./-]+)";$/m.exec(code)?.[1];
  const builds = code.match(/\["build",[^\]]*\]/g) ?? [];
  if (context === undefined || builds.length !== 1 || builds[0] !== '["build", "--quiet", "--tag", RUNTIME_IMAGE, RUNTIME_IMAGE_CONTEXT]') throw new Error(`${RUNTIME_BUILD}: cannot derive the context of the runtime image`);
  return posix.normalize(context);
}

const cacheMount = (word: string): boolean => {
  const options = word.slice("--mount=".length).split(",").map((option) => option.split("=")[0]!);
  return word.startsWith("--mount=type=cache,") && options.every((option) => CACHE_OPTIONS.has(option));
};

// Les sources des COPY pris dans le contexte ; ceux d'une étape précédente
// viennent de fichiers déjà lus.
export function copiedSources(dockerfile: string, name: string): string[] {
  const sources: string[] = [];
  const stages = new Set<string>();
  const instructions = dockerfile
    .split(/\r?\n/)
    .filter((line) => !COMMENT.test(line))
    .join("\n")
    .replace(/\\\n/g, " ")
    .split("\n");
  for (const instruction of instructions) {
    const refuse = (): never => {
      throw new Error(`${name}: cannot derive the image sources from ${JSON.stringify(instruction)}`);
    };
    const [keyword = "", ...words] = instruction.trim().split(/\s+/);
    const upper = keyword.toUpperCase();
    if (upper === "ADD" || upper === "ONBUILD" || instruction.includes("<<")) refuse();
    if (upper === "RUN" && words.some((word) => word.startsWith("--mount") && !cacheMount(word))) refuse();
    if (upper === "FROM" && words[1]?.toUpperCase() === "AS") stages.add(words[2]!);
    if (upper !== "COPY") continue;
    const flags = words.filter((word) => word.startsWith("--"));
    const paths = words.filter((word) => !word.startsWith("--"));
    if (paths.length < 2 || paths.some((path) => /[[\]"'*?$]/.test(path))) refuse();
    if (flags.length > 0) {
      const from = /^--from=(.+)$/.exec(flags[0]!)?.[1];
      if (flags.length > 1 || from === undefined || !stages.has(from)) refuse();
      continue;
    }
    sources.push(...paths.slice(0, -1).map((path) => posix.normalize(path).replace(/\/$/, "")));
  }
  return sources;
}

export function derivedImageSources(read: (path: string) => string): { services: string[]; sources: string[] } {
  const services = builtServices(read(COMPOSE));
  const sources = Object.values(services).flatMap((dockerfile) => [dockerfile, ...copiedSources(read(dockerfile), dockerfile)]);
  const context = runtimeContext(read(RUNTIME_BUILD));
  const runtime = `${context}/Dockerfile`;
  const ofRuntime = [runtime, ...copiedSources(read(runtime), runtime).map((path) => posix.join(context, path))];
  return { services: Object.keys(services).toSorted(), sources: [...new Set([".dockerignore", COMPOSE, ...sources, ...ofRuntime])].toSorted() };
}

export function imageSourcesAt(root: string, commit: string): ImageSources {
  const { services, sources } = derivedImageSources((path) => gitOut(root, ["show", `${commit}:${path}`]));
  const same = (found: readonly string[], closed: readonly string[]) => JSON.stringify(found) === JSON.stringify(closed.toSorted());
  if (!same(services, IMAGE_SERVICES)) throw new Error(`the stack of ${commit} builds ${services.join(", ")}, where the closed list has ${IMAGE_SERVICES.join(", ")}`);
  if (!same(sources, IMAGE_SOURCES)) throw new Error(`the image sources of ${commit} are ${sources.join(", ")}, not the closed list of the spec`);
  return { commit, objects: Object.fromEntries(sources.map((path) => [path, gitOut(root, ["rev-parse", "--verify", `${commit}:${path}`]).trim()])) };
}

// Les écarts entre deux commits ; une source absente d'un côté en est un.
export function imageSourceDifferences(a: ImageSources, b: ImageSources): string[] {
  return IMAGE_SOURCES.filter((path) => a.objects[path] === undefined || a.objects[path] !== b.objects[path]).map((path) => `image source ${path}: ${a.objects[path] ?? "absent"} at ${a.commit} against ${b.objects[path] ?? "absent"} at ${b.commit}`);
}
