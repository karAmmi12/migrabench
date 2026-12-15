// Mémoire et processeur de la pile fournie (#311, spec 07, « Mémoire et
// processeur » ; arbitrage de Karim du 15/12, cas 12). Deux relevés de
// scripts/provided-stack-memory.ts, sous le verrou du banc, la pile de mesure
// arrêtée :
// - memory-trial-limits.json, sous les limites d'essai (1 Gio, 256 Mio) : leur
//   somme ne tient pas dans la VM ; les limites de la pile valent son pic
//   × 1,5, arrondi au Mio au-dessus ;
// - memory.json, sous ces limites : le pic y reste, aucun conteneur n'est tué,
//   aucune réponse 5xx. La limite de l'agent est celle de décembre.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { containerMemoryBytes } from "../../score/kit-campaign.ts";
import { ROOT } from "../../shared/root.ts";

const MIB = 1024 * 1024;
const read = (name: string) => JSON.parse(readFileSync(join(ROOT, "fixtures/provided-stack", name), "utf8"));
const trial = read("memory-trial-limits.json");
const final = read("memory.json");
const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const agent = containerMemoryBytes(final.vm.totalBytes);
const total = (limits: { application: { memoryBytes: number }; archive: { memoryBytes: number } }, reading: typeof final) => agent + limits.application.memoryBytes + limits.archive.memoryBytes + reading.peaks.gateway + reading.vm.systemBytes;

describe("memory of the provided stack", () => {
  it("leaves the limit of the agent as in December", () => {
    expect(agent).toBe(6_162_665_472);
    expect(final.vm.totalBytes).toBe(8_216_887_296);
  });

  it("did not fit with the trial limits", () => {
    expect(trial.limits).toEqual({ application: { memoryBytes: 1024 * MIB, cpus: 1 }, archive: { memoryBytes: 256 * MIB, cpus: 1 } });
    expect(total(trial.limits, trial)).toBeGreaterThan(trial.vm.totalBytes);
  });

  it("sets each limit to the trial peak times 1.5, rounded up to the MiB, one processor each", () => {
    for (const service of ["application", "archive"] as const) {
      expect(stack.limits[service]).toEqual({ memoryBytes: Math.ceil((trial.peaks[service] * 1.5) / MIB) * MIB, cpus: 1 });
    }
  });

  it("was read again under these limits, on a clean tree: peaks within, nothing killed, no 5xx", () => {
    expect(final.treeClean).toBe(true);
    expect(final.limits).toEqual(stack.limits);
    expect(final.oomKilled).toEqual({ application: false, archive: false });
    expect(final.peaks.application).toBeLessThanOrEqual(stack.limits.application.memoryBytes);
    expect(final.peaks.archive).toBeLessThanOrEqual(stack.limits.archive.memoryBytes);
    expect(Object.keys(final.statuses).filter((status) => status.startsWith("5"))).toEqual([]);
    expect(final.statuses["200"]).toBeGreaterThan(0);
  });

  it("fits in the VM with the gateway and the system, as read under these limits", () => {
    expect(total(stack.limits, final)).toBeLessThanOrEqual(final.vm.totalBytes);
  });
});
