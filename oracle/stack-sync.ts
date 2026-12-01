// Pile commune à tous les worktrees (#92, #102) : les images du legacy et de
// l'archivage viennent de la dernière copie du dépôt qui les a construites.
// `npm test` (scripts/stack-sync.ts), sous le verrou du banc et avant Vitest,
// reconstruit la pile quand ses images ne viennent pas de cette copie (#179),
// au lieu de laisser les tests sur la vraie pile échouer en demandant de lancer
// `npm run stack:up` à la main.
import { StackNotFromCopy } from "./stack-images.ts";

export interface SyncStackOptions {
  // Lève StackNotFromCopy quand les images ne viennent pas de cette copie.
  verify: () => Promise<void>;
  // Reconstruit la pile depuis cette copie (`npm run stack:up`).
  rebuild: () => Promise<void>;
  log: (line: string) => void;
}

// Rend "unchanged" quand les images viennent de cette copie, "rebuilt" quand
// elle les a reconstruites. Toute autre erreur est relevée sans reconstruire,
// et une pile qui, reconstruite, ne vient toujours pas de cette copie échoue.
export async function syncStack({ verify, rebuild, log }: SyncStackOptions): Promise<"unchanged" | "rebuilt"> {
  try {
    await verify();
    return "unchanged";
  } catch (error) {
    if (!(error instanceof StackNotFromCopy)) throw error;
    log(`Stack not built from this copy of the repository: rebuilding it with npm run stack:up. ${error.message}`);
  }
  await rebuild();
  await verify();
  return "rebuilt";
}
