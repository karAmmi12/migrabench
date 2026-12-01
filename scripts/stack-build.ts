// Démarrage de la pile de développement avec un sel tiré pour elle, partagé
// par `npm run stack:up` (scripts/stack-up.ts) et par `npm test`, qui
// reconstruit la pile d'une autre copie du dépôt (scripts/stack-sync.ts, #179).
// L'appelant tient le verrou du banc pendant toute la durée.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { contextDigestEnv, stackContextDigests } from "../oracle/stack-images.ts";
import { BROWSER_TOKEN_ENV, DEV_BROWSER_TOKEN_FILE, newBrowserToken } from "../shared/browser-token.ts";
import { DEV_SALT_FILE, DEV_SALT_FILE_FROM_ROOT } from "./dev-archive-salt.ts";

// Rend le code de sortie de `docker compose up`, ou lève si Docker ne se lance pas.
export async function buildStack(): Promise<number> {
  const salt = randomBytes(32).toString("hex");
  // Jeton du navigateur du banc (#134), relu par les tests comme le sel.
  const browserToken = newBrowserToken();
  // Écrit avant le démarrage : le fichier donne toujours le dernier sel passé à la pile.
  writeFileSync(DEV_SALT_FILE, `${salt}\n`, { mode: 0o600 });
  writeFileSync(DEV_BROWSER_TOKEN_FILE, `${browserToken}\n`, { mode: 0o600 });
  const up = spawnSync("docker", ["compose", "up", "--detach", "--build", "--wait"], {
    stdio: "inherit",
    env: { ...process.env, ...contextDigestEnv(await stackContextDigests()), ARCHIVE_SALT: salt, [BROWSER_TOKEN_ENV]: browserToken },
  });
  if (up.error) throw up.error;
  if (up.status === 0) console.log(`Stack up with a development salt, written to ${DEV_SALT_FILE_FROM_ROOT}: never use it for a measured run.`);
  return up.status ?? 1;
}
