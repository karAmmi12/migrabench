// Le relais de la passerelle vers l'API d'OpenAI, pour Codex en mode clé
// d'API (#256, point B7 de la revue de conception, validée par Karim le
// 04/12). Serveur local factice : aucun Docker, aucun réseau extérieur.
//
// FIXTURES CONSTRUITES d'après une sonde hors réseau du 04/12 (Codex CLI
// 0.174.0 avec `openai_base_url` : route, champs du corps, types d'outils
// `function`, `custom` et `tool_search`) ; les réponses sont inventées. Aucune
// exécution avec une vraie clé.
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type GatewayEntry, type RelayRules, startGateway } from "../../../runner/agents/gateway/gateway.ts";

const closers: Server[] = [];
afterEach(() => {
  for (const server of closers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const port = (server: Server) => (server.address() as AddressInfo).port;
const listening = (server: Server) => new Promise<Server>((done) => server.listen(0, "127.0.0.1", () => done(server)));
const STREAM = 'event: response.completed\ndata: {"type":"response.completed","response":{"model":"gpt-5.5","usage":{"input_tokens":11,"output_tokens":7}}}\n\n';

async function gateway() {
  const received: string[] = [];
  const upstream = await listening(
    createServer((incoming, answer) => {
      incoming.resume();
      incoming.on("end", () => {
        received.push(String(incoming.headers.authorization));
        answer.writeHead(200, { "content-type": "text/event-stream" }).end(STREAM);
      });
    }),
  );
  closers.push(upstream);
  const relay: RelayRules = { api: "openai", upstream: `http://127.0.0.1:${port(upstream)}`, name: "gpt-5.5", annex: [], effort: "high", credential: { variable: "CODEX_API_KEY", header: "authorization" } };
  const entries: GatewayEntry[] = [];
  const server = startGateway({ connect: [], relay }, (entry) => entries.push(entry), 0, "127.0.0.1", { CODEX_API_KEY: "real-key" });
  closers.push(server);
  await new Promise((done) => server.on("listening", done));
  const call = (body: unknown, method = "POST", path = "/v1/responses") =>
    new Promise<number>((done, failed) => {
      const content = JSON.stringify(body);
      const sent = request({ host: "127.0.0.1", port: port(server), method, path, headers: { authorization: "Bearer sk-placeholder", "content-length": Buffer.byteLength(content) } }, (answer) => {
        answer.resume();
        answer.on("end", () => done(answer.statusCode ?? 0));
      });
      sent.on("error", failed);
      sent.end(content);
    });
  return { call, entries, received };
}

const ask = (change: Record<string, unknown> = {}) => ({ model: "gpt-5.5", stream: true, store: false, reasoning: { effort: "high" }, input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] }], tools: [{ type: "function", name: "shell" }, { type: "custom", name: "apply_patch" }, { type: "tool_search", execution: "client" }], ...change });

describe("the relay to the OpenAI API", () => {
  it("relays a request of the declared model with the key of the gateway", async () => {
    const { call, entries, received } = await gateway();

    expect(await call(ask())).toBe(200);
    expect(received).toEqual(["Bearer real-key"]);
    expect(entries).toMatchObject([{ path: "/v1/responses", model: "gpt-5.5", effort: "high", allowed: true, completed: true, served: "gpt-5.5" }]);
  });

  it.each([
    ["another model", ask({ model: "gpt-5.5-pro" }), "model"],
    ["another effort", ask({ reasoning: { effort: "xhigh" } }), "effort"],
    ["a field not relayed", ask({ previous_response_id: "r" }), "field previous_response_id"],
    ["a web search run by OpenAI", ask({ tools: [{ type: "web_search" }] }), "tool web_search"],
    ["a tool search run by OpenAI", ask({ tools: [{ type: "tool_search", execution: "server" }] }), "tool tool_search"],
    ["an image OpenAI would fetch", ask({ input: [{ type: "message", content: [{ type: "input_image", image_url: "https://example.com/a.png" }] }] }), "URL"],
    ["a file OpenAI would fetch", ask({ input: [{ type: "message", content: [{ type: "input_file", file_url: "https://example.com/a" }] }] }), "URL"],
  ])("refuses %s", async (_, body, refusal) => {
    const { call, entries, received } = await gateway();

    expect(await call(body)).toBe(403);
    expect(received).toEqual([]);
    expect(entries).toMatchObject([{ allowed: false, refusal: expect.stringContaining(refusal) }]);
  });

  it("relays an image given in the request itself, and refuses the websocket the tool tries first", async () => {
    const { call, received } = await gateway();

    expect(await call(ask({ input: [{ type: "message", content: [{ type: "input_image", image_url: "data:image/png;base64,AA==" }] }] }))).toBe(200);
    expect(await call({}, "GET")).toBe(403);
    expect(received).toHaveLength(1);
  });
});
