// Sonde d'isolement derrière la passerelle (#236) : le contenu attendu de
// /work est son sixième argument, la notice de la pile fournie comprise
// (#311) ; sans lui, celui de décembre.
import { describe, expect, it } from "vitest";
import { GATEWAY_ISOLATION_SCRIPT } from "../../../runner/agent-run/isolation.ts";

describe("the expected content of /work", () => {
  it("is the sixth argument, and the one of December without it", () => {
    expect(GATEWAY_ISOLATION_SCRIPT).toContain('expected="${6:-brief.md legacy-app }"');
    expect(GATEWAY_ISOLATION_SCRIPT).toContain('if [ "$files" = "$expected" ]; then');
    expect(GATEWAY_ISOLATION_SCRIPT).not.toContain('if [ "$files" = "brief.md legacy-app " ]');
  });
});
