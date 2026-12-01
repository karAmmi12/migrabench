// Lancé par `npm test` (scripts/test.ts), qui tient déjà le verrou du banc :
// si les images de la pile ne viennent pas de cette copie du dépôt, la pile
// est reconstruite (#179). Ne prend pas le verrou lui-même.
import { StackNotFromCopy, stackContextDigests, verifyBuiltImages } from "../oracle/stack-images.ts";
import { syncStack } from "../oracle/stack-sync.ts";
import { buildStack } from "./stack-build.ts";

try {
  await syncStack({
    verify: async () => verifyBuiltImages(await stackContextDigests()),
    rebuild: async () => {
      const status = await buildStack();
      if (status !== 0) throw new Error(`docker compose up failed with code ${status}`);
    },
    log: (line) => console.error(line),
  });
} catch (error) {
  console.error(error instanceof StackNotFromCopy ? error.message : `Cannot sync the stack: ${(error as Error).message}`);
  process.exit(1);
}
