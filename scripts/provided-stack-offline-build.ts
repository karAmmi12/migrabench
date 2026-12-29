// Construction témoin de la pile fournie hors réseau (#332) : le stage Maven
// de application.Dockerfile, sur le même contexte que `agent-run
// --build-provided-stack`, avec `--network=none`. Elle réussit seulement si le
// cache de BuildKit de la pile contient tout ce que Maven demande. Un
// commentaire unique à la fin du pom.xml force Maven à tourner : sans lui, une
// seconde construction reprendrait les couches de la première (et `--no-cache`
// monterait un cache vide, #149).
//
// `type=cacheonly` : aucune image n'est produite ni étiquetée. Les images que
// G2 fige viennent de `--build-provided-stack` seul.
//
// Usage : node scripts/provided-stack-offline-build.ts
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildContext, writeContext } from "../runner/provided-stack/context.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../runner/provided-stack/description.ts";
import { DOCKER_TIMEOUTS } from "../shared/docker-timeouts.ts";
import { ROOT } from "../shared/root.ts";
import { expurgate, readLegacyFiles } from "./legacy-copy.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const context = writeContext(buildContext(ROOT, stack, expurgate(readLegacyFiles(ROOT))));
try {
  appendFileSync(join(context, "legacy-app/pom.xml"), `<!-- ${randomUUID()} -->\n`);
  const { status, error } = spawnSync("docker", ["buildx", "build", "--network=none", "--target=build", "--output=type=cacheonly", "--file", join(context, "application.Dockerfile"), context], { stdio: "inherit", timeout: DOCKER_TIMEOUTS.imageBuild });
  if (error !== undefined) console.error(error.message);
  process.exitCode = status ?? 1;
} finally {
  rmSync(context, { recursive: true, force: true });
}
