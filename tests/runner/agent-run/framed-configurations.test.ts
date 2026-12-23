// Les deux configurations de contrôle cadrées (#312) : le vrai `framingKit`
// du dépôt, et rien d'autre que le cadrage face aux runs sans cadrage du même
// outil. Une modification du kit fait échouer ce test jusqu'à ce qu'elles
// soient refaites.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expectedOf } from "../../../runner/agent-run/conditions.ts";
import { ADAPTERS } from "../../../runner/agents/index.ts";
import { framingFiles } from "../../../score/configuration-git.ts";
import { type ConfigurationFile, framingKitOf } from "../../../score/configuration.ts";
import { ROOT } from "../../../shared/root.ts";

const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")) as ConfigurationFile;

describe.each([
  ["claude-code-framed", "claude-code-without-framing"],
  ["antigravity-cli-flash-lite-framed", "antigravity-cli-without-framing"],
])("the framed control configuration %s", (id, plainId) => {
  const file = read(`fixtures/control-runs/${id}.json`);
  const plain = read(`results/configurations/${plainId}.json`);

  it("declares the digests of the versioned framing files", () => {
    expect(file.framingKit).toEqual(framingKitOf(framingFiles(ROOT)));
  });

  it("differs from the configuration without framing by its framing alone", () => {
    const { campaign: _, framingKit: __, ...rest } = { ...file, campaign: undefined };
    const { campaign: ___, ...december } = plain;
    expect(rest).toEqual({ ...december, id, framing: "with-framing", directory: `candidates/${id}`, runs: [], substituted: [], interruptions: [] });
  });

  it("declares the model, the effort, the access, the kit and the gateway rules that the five runs give", () => {
    const { values } = expectedOf(ROOT, ADAPTERS.get(file.tool)!, 14);
    expect({ model: file.model, effort: file.effort, access: file.access, kit: file.kit }).toEqual({ model: values.model, effort: values.effort, access: values.access, kit: values.kit });
    expect(ADAPTERS.get(file.tool)!.network!(file, "").rules).toEqual(values.gatewayRules);
  });
});
