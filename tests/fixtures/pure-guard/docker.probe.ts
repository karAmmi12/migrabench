import { spawnSync } from "node:child_process";
import { it } from "vitest";

// Le résultat est ignoré : la garde doit faire échouer le test quand même.
it("launches docker and ignores the outcome", () => {
  spawnSync("docker", ["ps"]);
});
