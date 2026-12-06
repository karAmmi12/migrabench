// Lecteurs de Codex CLI sur le vrai journal du run de contrôle hors campagne
// 20261206T132247Z (#236 ; ADR 0014) : codex-cli 0.174.0, qwen3.5:4b par
// Ollama 0.40.21, derrière la passerelle du banc. Les fichiers sont ceux du
// commit 8b252b9, lus en place ; l'extrait du journal d'Ollama en est la
// confrontation (fixtures/.../ollama-extract.md). La passerelle fait foi pour
// les jetons : le journal de l'outil en donne un total qu'elle ne retrouve pas.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentCost } from "../../score/cost.ts";
import { sessionModels, sessionStart, substitution } from "../../score/session-models.ts";
import { ROOT } from "../../shared/root.ts";

const RUN = "fixtures/control-runs/codex-cli-off-campaign/20261206T132247Z";
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const JOURNAL = read(`${RUN}/provenance/session.jsonl`);
const GATEWAY = read(`${RUN}/provenance/gateway.jsonl`);
const ROLLOUT = read(`${RUN}/provenance/rollout.jsonl`);
const OLLAMA = read(`${RUN}/ollama-extract.log`);
const RECORD = JSON.parse(read(`${RUN}/provenance/agent-run.json`));
const parse = (text: string): Record<string, any>[] => text.split("\n").filter(Boolean).map((line) => JSON.parse(line));
const served = parse(GATEWAY).filter((line) => line["kind"] === "request" && line["path"] === "/v1/responses" && line["allowed"] === true && line["completed"] === true);
const cost = (gateway?: string) => agentCost("codex-cli", { path: `${RUN}/provenance/session.jsonl`, text: JOURNAL }, { access: "local", ...(gateway === undefined ? {} : { gateway }) });

describe("the cost of the real local run of Codex", () => {
  // Sommes relevées à part sur les 1547 requêtes servies en entier du journal
  // de la passerelle : 52 625 522 entrées dont 51 543 059 lues du cache, et
  // 475 716 sorties. Le journal de l'outil dit 52 839 496, 51 756 479 et 477 379.
  it("is read in the log of the gateway, the input without the cache read", () => {
    const read = cost(GATEWAY);

    expect(served).toHaveLength(1547);
    expect(read.values).toEqual({ inputTokens: 1082463, cacheReadTokens: 51543059, outputTokens: 475716 });
    expect(read.notMeasured).toEqual(["local-usage-missing", "not-exposed"]);
  });

  it("is not measured without the log of the gateway, whatever the journal of the tool says", () => {
    expect(cost()).toMatchObject({ values: {}, notMeasured: ["no-gateway-log"] });
  });

  it("is measured only for the requests served in full, whatever the tool counted", () => {
    const tool = JSON.parse(JOURNAL.split("\n").filter((line) => line.includes("turn.completed"))[0] as string).usage;

    expect(tool.input_tokens).toBe(52839496);
    expect(cost(GATEWAY).values.inputTokens! + cost(GATEWAY).values.cacheReadTokens!).toBe(52625522);
  });

  // Ollama écrit pour chaque requête le nombre de jetons de son prompt et ceux
  // qu'il a repris de son cache : ce sont, à l'unité, `input_tokens` et
  // `cached_tokens` de la passerelle. L'entrée compte donc le cache.
  it("counts the cache read in the input tokens: the model server says so itself", () => {
    const hits = OLLAMA.split("\n").flatMap((line) => /msg="cache hit" total=(\d+) matched=\d+ cached=(\d+)/.exec(line)?.slice(1, 3).map(Number) ?? []);
    const pairs = new Map<string, number>();
    for (let index = 0; index < hits.length; index += 2) pairs.set(`${hits[index]}/${hits[index + 1]}`, (pairs.get(`${hits[index]}/${hits[index + 1]}`) ?? 0) + 1);
    const cached = served.filter((request) => request["usage"].input_tokens_details.cached_tokens > 0);
    const unmatched = cached.filter((request) => {
      const key = `${request["usage"].input_tokens}/${request["usage"].input_tokens_details.cached_tokens}`;
      const left = pairs.get(key) ?? 0;
      pairs.set(key, left - 1);
      return left <= 0;
    });

    expect(cached).toHaveLength(1521);
    expect(unmatched).toEqual([]);
  });

  // Une réponse dont le contenu hors réflexion tient en moins d'octets que ses
  // jetons de sortie ne peut pas les avoir exclus : un jeton fait au moins un
  // octet. Les fenêtres vont d'une requête à la suivante.
  it("counts the thinking in the output tokens: some responses have more tokens than bytes outside it", () => {
    const items = parse(ROLLOUT).filter((line) => line["type"] === "response_item" && line["payload"].role !== "user" && ["reasoning", "function_call", "message"].includes(line["payload"].type));
    const witnesses = served.filter((request, index) => {
      const end = (served[index + 1]?.["at"] as string | undefined) ?? "9";
      const window = items.filter((item) => request["at"] <= item["timestamp"] && item["timestamp"] < end);
      if (!window.some((item) => item["payload"].type === "reasoning")) return false;
      const outside = window.filter((item) => item["payload"].type !== "reasoning").reduce((sum, item) => sum + Buffer.byteLength(item["payload"].arguments ?? JSON.stringify(item["payload"].content ?? "")), 0);
      return request["usage"].output_tokens > outside;
    });

    expect(witnesses.length).toBe(834);
  });

  // Le fournisseur local ne renseigne pas la réflexion, alors que le journal
  // la montre : un zéro n'est pas une mesure (D2).
  it("does not read the thinking tokens: the provider gives zero where the journal shows reasoning", () => {
    expect(parse(JOURNAL).filter((line) => line["type"] === "item.completed" && line["item"].type === "reasoning").length).toBe(1539);
    expect(served.every((request) => request["usage"].output_tokens_details.reasoning_tokens === 0)).toBe(true);
    expect(cost(GATEWAY).values).not.toHaveProperty("thinkingTokens");
  });
});

describe("the models of the real local run of Codex", () => {
  const declared = { model: "qwen3.5:4b", annexModels: [], effort: "high" };

  it("are read in the log of the gateway, which refused the model Codex asks for by itself", () => {
    const refused = parse(GATEWAY).filter((line) => line["path"] === "/v1/responses" && line["allowed"] === false);
    const session = sessionModels("codex-cli", JOURNAL, { access: "local", gateway: GATEWAY });

    expect(refused).toHaveLength(24);
    expect(new Set(refused.map((request) => request["model"]))).toEqual(new Set(["gpt-6.2-sol"]));
    expect(session).toMatchObject({ main: ["qwen3.5:4b"], annex: [], effort: "high", modelApiMs: 12320003 });
    expect(substitution(declared, session)).toMatchObject({ substituted: false, effortChecked: true });
  });

  it("show an answered session, opened by a thread", () => {
    expect(sessionStart("codex-cli", JOURNAL, { access: "local", gateway: GATEWAY })).toMatchObject({ started: true, answered: true });
  });
});

describe("the memory and the unloading of the real local run", () => {
  it("fix the threshold: the drop measured during the run, plus the margin of 1 GiB", () => {
    const { availableAfterLoadBytes, minAvailableDuringRunBytes } = RECORD.modelServer.memory;
    const config = JSON.parse(read("fixtures/control-runs/codex-cli-off-campaign.json"));

    expect([availableAfterLoadBytes, minAvailableDuringRunBytes]).toEqual([10726916096, 4790861824]);
    expect(config.localModel.minAvailableMemoryBytes).toBe(7009796096);
  });

  it("show the model unloaded when the run ends: the unload call, then the runner stopped", () => {
    const end = OLLAMA.split("\n").filter(Boolean);
    const unload = end.findIndex((line) => line.includes("18:00:59 | 200 |      1ms"));

    expect(RECORD.endedAt).toBe("2026-12-06T17:00:56.703Z");
    expect(end[unload]).toContain('POST     "/api/generate"');
    expect(end[unload + 1]).toContain('msg="stopping mlx runner subprocess"');
  });
});
