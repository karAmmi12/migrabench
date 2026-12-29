// Le témoin de compte (spec 07, modification du 29/12/2026) : la configuration
// des cinq runs sans cadrage de Claude Code, au nom et aux listes de runs près, et au contrôle
// des conditions qu'elle demande.
// Le compte ne s'y lit pas : la configuration n'en porte que l'offre.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { expectedOf } from "../../../runner/agent-run/conditions.ts";
import { ADAPTERS } from "../../../runner/agents/index.ts";
import type { ConfigurationFile } from "../../../score/configuration.ts";
import { ROOT } from "../../../shared/root.ts";

const read = (path: string) => JSON.parse(readFileSync(join(ROOT, path), "utf8")) as ConfigurationFile;
const ID = "claude-code-account-witness";
const file = read(`fixtures/control-runs/${ID}.json`);

it("differs from the configuration without framing by its name, its runs and the check of its conditions alone", () => {
  const { campaign: _, ...december } = read("results/configurations/claude-code-without-framing.json");
  expect(file).toEqual({ ...december, id: ID, directory: `candidates/${ID}`, runs: [], substituted: [], interruptions: [], checkConditions: true });
});

it("declares the model, the effort, the access, the kit and the gateway rules that the five runs give", () => {
  const { values } = expectedOf(ROOT, ADAPTERS.get(file.tool)!, 14);
  expect({ model: file.model, effort: file.effort, access: file.access, kit: file.kit }).toEqual({ model: values.model, effort: values.effort, access: values.access, kit: values.kit });
  expect(ADAPTERS.get(file.tool)!.network!(file, "").rules).toEqual(values.gatewayRules);
});
