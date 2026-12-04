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
const KIT = { format: KIT_CAMPAIGN_FORMAT, ceilingMs: 3_600_000, n: 5, dockerVm: VM };

describe("the campaign file of the kit", () => {
  it("reads the ceiling, N and the Docker VM", () => {
    expect(checkKitCampaign(KIT, "prompts/as-is/campaign.json")).toEqual(KIT);
  });

  it("refuses a file without the memory or the version of the Docker VM", () => {
    expect(() => checkKitCampaign({ ...KIT, dockerVm: { desktop: DESKTOP } }, "k.json")).toThrow(ScoreError);
    expect(() => checkKitCampaign({ ...KIT, dockerVm: { memoryBytes: 8216887296 } }, "k.json")).toThrow("k.json gives no Docker VM");
    expect(() => checkKitCampaign({ ...KIT, n: 0 }, "k.json")).toThrow("k.json gives no ceiling and no N");
    expect(() => checkKitCampaign({ ...KIT, format: "kit-campaign/0" }, "k.json")).toThrow("kit-campaign/1");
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
