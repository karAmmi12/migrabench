// Le fichier de campagne du kit (`prompts/as-is/campaign.json`) et la
// mémoire de la VM de Docker (spec de l'étape 6, « Prompt et kit figés » ;
// revue de conception de #250, C1 corrigé par Karim le 04/12).
//
// Valeurs relevées le 04/12 sur la machine de campagne : `docker info`
// donne MemTotal 8216887296, `docker version` donne la plateforme serveur
// « Docker Desktop 4.55.0 (213807) ». La limite du conteneur du run de
// contrôle 20261204T134901Z (6162665472) en est la part fixe.
import { describe, expect, it } from "vitest";
import { ScoreError } from "../../score/input.ts";
import { DOCKER_VM_OF_04_12 } from "./agent-records.ts";
import { checkKitCampaign, containerMemoryBytes, dockerVmProblem, KIT_CAMPAIGN_FORMAT } from "../../score/kit-campaign.ts";

const DESKTOP = DOCKER_VM_OF_04_12.desktop;
const VM = { memoryBytes: DOCKER_VM_OF_04_12.vmMemoryBytes, desktop: DESKTOP };
// Ordre de la phase D (G4 et G6 de la revue de conception de #237) : cinq
// références, la première et la dernière en tête et en fin, chaque rang de
// chaque configuration une fois, dans l'ordre des rangs.
const C = "claude-code-without-framing";
const A = "antigravity-cli-without-framing";
const R = (reference: number) => ({ reference });
const c = (rank: number) => ({ configuration: C, rank });
const a = (rank: number) => ({ configuration: A, rank });
const PHASE_D = [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), R(4), R(5)];
const KIT = { format: KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n: 3, dockerVm: VM, phaseD: PHASE_D };

describe("the campaign file of the kit", () => {
  it("reads the ceiling, N, the Docker VM and the order of phase D", () => {
    expect(checkKitCampaign(KIT, "prompts/as-is/campaign.json")).toEqual(KIT);
  });

  it("refuses a file without the memory or the version of the Docker VM", () => {
    expect(() => checkKitCampaign({ ...KIT, dockerVm: { desktop: DESKTOP } }, "k.json")).toThrow(ScoreError);
    expect(() => checkKitCampaign({ ...KIT, dockerVm: { memoryBytes: 8216887296 } }, "k.json")).toThrow("k.json gives no Docker VM");
    expect(() => checkKitCampaign({ ...KIT, n: 0 }, "k.json")).toThrow("k.json gives no ceiling and no N");
    expect(() => checkKitCampaign({ ...KIT, format: "kit-campaign/0" }, "k.json")).toThrow("kit-campaign/1");
  });

  it("refuses a file without the order of phase D (G6 of the review of #237)", () => {
    const { phaseD: _, ...without } = KIT;
    expect(() => checkKitCampaign(without, "k.json")).toThrow("k.json gives no order of phase D");
    expect(() => checkKitCampaign({ ...KIT, phaseD: [] }, "k.json")).toThrow("k.json gives no order of phase D");
  });

  it.each([
    ["four references", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), R(4)], "k.json gives 4 references in phase D, where a campaign has 5"],
    ["references out of order", [R(1), c(1), a(1), R(3), a(2), c(2), R(2), c(3), a(3), R(4), R(5)], "k.json numbers the references of phase D 1, 3, 2, 4, 5, where they go 1 to 5 in order"],
    ["no reference first", [c(1), R(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), R(4), R(5)], "k.json opens and closes phase D with something else than a reference"],
    ["no reference last", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), R(4), R(5), a(3)], "k.json opens and closes phase D with something else than a reference"],
    ["a rank missing", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), R(4), R(5)], `k.json gives ranks 1, 2 of ${A} in phase D, where N is 3: each rank once, in order`],
    ["a rank twice", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), a(3), R(4), R(5)], `k.json gives ranks 1, 2, 3, 3 of ${A} in phase D, where N is 3: each rank once, in order`],
    ["ranks out of order", [R(1), c(1), a(2), R(2), a(1), c(2), R(3), c(3), a(3), R(4), R(5)], `k.json gives ranks 2, 1, 3 of ${A} in phase D, where N is 3: each rank once, in order`],
    ["references only", [R(1), R(2), R(3), R(4), R(5)], "k.json gives no candidate in phase D"],
    ["an entry of no known shape", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), { configuration: C }, R(4), R(5)], "k.json has an entry of phase D that is neither a reference nor a configuration with its rank"],
    ["a rank that is no integer", [R(1), c(1), a(1), R(2), a(2), c(2), R(3), c(3), a(3), R(4), { reference: 5, rank: 1 }], "k.json has an entry of phase D that is neither a reference nor a configuration with its rank"],
  ])("refuses an order of phase D with %s", (_, phaseD, message) => {
    expect(() => checkKitCampaign({ ...KIT, phaseD }, "k.json")).toThrow(message);
  });

  it("gives the memory limit of the container as the fixed share of the VM: the real control run", () => {
    expect(containerMemoryBytes(8216887296)).toBe(6162665472);
  });
});

describe("the Docker VM against the kit (C1 of the review of #250)", () => {
  it("accepts the same memory to the byte", () => {
    expect(dockerVmProblem(VM, VM)).toBeUndefined();
  });

  it("refuses another memory, even by one byte, and names the probable cause with both versions when they differ", () => {
    expect(dockerVmProblem(VM, { memoryBytes: 8216887295, desktop: DESKTOP })).toBe(
      "The Docker VM has 8216887295 bytes of memory, where the kit fixes 8216887296: set the memory of Docker Desktop back to the value of the kit, then launch again; nothing is recorded",
    );
    expect(dockerVmProblem(VM, { memoryBytes: 8212692992, desktop: "Docker Desktop 4.56.0 (215000)" })).toBe(
      "The Docker VM has 8212692992 bytes of memory, where the kit fixes 8216887296: Docker Desktop 4.56.0 (215000) runs, where the kit was fixed with Docker Desktop 4.55.0 (213807); an update of Docker Desktop changes the memory its VM sees, install Docker Desktop 4.55.0 (213807) again, then launch again; nothing is recorded",
    );
  });
});
