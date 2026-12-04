// Le relais de la passerelle vers l'API d'un modèle distant (#256 ; revue de
// conception validée par Karim le 04/12 : A1 à A5, B2, C2, C3). Serveurs
// locaux factices : aucun Docker, aucun réseau extérieur.
//
// Les corps de requête sont construits d'après la sonde hors réseau du 04/12
// (commit 6e268ca, Claude Code 2.1.332 : champs du corps, `output_config`,
// `thinking`, en-têtes) ; les réponses sont inventées. La sonde avec le vrai
// jeton les confirme.
import { createServer, type IncomingHttpHeaders, request, type Server } from "node:http";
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

const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const stream = (model: string) =>
  event("message_start", { message: { type: "message", model, usage: { input_tokens: 100, output_tokens: 1 } } }) +
  event("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }) +
  event("message_stop", {});

interface Received {
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body?: string;
}

const SECRET = "real-secret-of-the-gateway";

async function gateway(change: Partial<RelayRules> = {}, reply: Reply = {}) {
  const received: Received[] = [];
  const upstream = await listening(
    createServer((incoming, answer) => {
      let body = "";
      incoming.on("data", (chunk) => (body += chunk));
      incoming.on("end", () => {
        received.push({ url: incoming.url ?? "", headers: incoming.headers, body });
        answer.writeHead(reply.status ?? 200, { "content-type": "text/event-stream", ...reply.headers });
        answer.end(reply.body ?? stream("claude-sonnet-5-5"));
      });
    }),
  );
  closers.push(upstream);
  const relay: RelayRules = { api: "anthropic", upstream: `http://127.0.0.1:${port(upstream)}`, name: "claude-sonnet-5-5", annex: ["claude-haiku-5-5"], effort: "high", credential: { variable: "CLAUDE_CODE_OAUTH_TOKEN", header: "authorization" }, ...change };
  const entries: GatewayEntry[] = [];
  const server = startGateway({ connect: [], relay }, (entry) => entries.push(entry), 0, "127.0.0.1", { [relay.credential.variable]: SECRET });
  closers.push(server);
  await new Promise((done) => server.on("listening", done));
  const call = (body: unknown, { method = "POST", path = "/v1/messages?beta=true", headers = {} as Record<string, string> } = {}) =>
    new Promise<{ status: number; text: string; headers: IncomingHttpHeaders }>((done, failed) => {
      const content = typeof body === "string" ? body : JSON.stringify(body);
      const sent = request({ host: "127.0.0.1", port: port(server), method, path, headers: { "content-type": "application/json", authorization: "Bearer sk-ant-oat01-placeholder", ...headers, "content-length": Buffer.byteLength(content) } }, (answer) => {
        let text = "";
        answer.on("data", (chunk) => (text += chunk));
        answer.on("end", () => done({ status: answer.statusCode ?? 0, text, headers: answer.headers }));
      });
      sent.on("error", failed);
      sent.end(content);
    });
  return { call, entries, received };
}

const ask = (change: Record<string, unknown> = {}) => ({
  model: "claude-sonnet-5-5",
  max_tokens: 64000,
  thinking: { type: "adaptive", display: "updates" },
  output_config: { effort: "high" },
  stream: true,
  system: [{ type: "text", text: "system" }],
  tools: [{ name: "Bash", description: "run", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: [{ type: "text", text: "secret prompt" }] }],
  ...change,
});
const requests = (entries: GatewayEntry[]) => entries.filter((entry) => entry.kind === "request");

describe("the relay to the API of a remote model", () => {
  it("relays a request of the declared model and effort, and logs the model that answers and its usage, without content", async () => {
    const { call, entries, received } = await gateway();
    const answer = await call(ask());

    expect(answer.status).toBe(200);
    expect(answer.text).toBe(stream("claude-sonnet-5-5"));
    expect(received.map(({ url }) => url)).toEqual(["/v1/messages?beta=true"]);
    expect(JSON.parse(received[0]!.body)).toEqual(ask());
    expect(requests(entries)).toMatchObject([{ path: "/v1/messages?beta=true", model: "claude-sonnet-5-5", effort: "high", allowed: true, status: 200, completed: true, served: "claude-sonnet-5-5", usage: { input_tokens: 100, output_tokens: 5 } }]);
    expect(JSON.stringify(entries)).not.toContain("secret prompt");
    expect(JSON.stringify(entries)).not.toContain(SECRET);
  });

  it("names the model the provider says it answered with, when it is another one", async () => {
    const { call, entries } = await gateway({}, { body: stream("claude-haiku-5-5") });
    await call(ask());

    expect(requests(entries)[0]).toMatchObject({ model: "claude-sonnet-5-5", served: "claude-haiku-5-5", completed: true });
  });

  it("puts the secret of the declared access, whatever the agent sends", async () => {
    const { call, received } = await gateway();
    await call(ask(), { headers: { "x-api-key": "key-of-the-agent", cookie: "session=1", "anthropic-beta": "oauth-2025-04-20", "anthropic-version": "2023-06-01", "x-stainless-os": "Linux", "accept-encoding": "gzip, br" } });

    const { headers } = received[0]!;
    expect(headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(headers["x-api-key"]).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(headers["accept-encoding"]).toBe("identity");
    expect(headers).toMatchObject({ "anthropic-beta": "oauth-2025-04-20", "anthropic-version": "2023-06-01", "x-stainless-os": "Linux" });
  });

  it("puts an API key in its own header, and no other access", async () => {
    const { call, received } = await gateway({ credential: { variable: "ANTHROPIC_API_KEY", header: "x-api-key" } });
    await call(ask());

    expect(received[0]!.headers["x-api-key"]).toBe(SECRET);
    expect(received[0]!.headers.authorization).toBeUndefined();
  });

  it("refuses to start without the secret of the declared access", () => {
    const relay: RelayRules = { api: "anthropic", upstream: "https://api.anthropic.com", name: "m", annex: [], effort: "high", credential: { variable: "ANTHROPIC_API_KEY", header: "x-api-key" } };

    expect(() => startGateway({ connect: [], relay }, () => undefined, 0, "127.0.0.1", {})).toThrow("ANTHROPIC_API_KEY");
  });

  it("gives the tool the rate limit headers of the provider, and logs the error it answers", async () => {
    const { call, entries } = await gateway({}, { status: 429, headers: { "content-type": "application/json", "retry-after": "7", "anthropic-ratelimit-unified-status": "rejected", "set-cookie": "a=1" }, body: '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}' });
    const answer = await call(ask());

    expect(answer.status).toBe(429);
    expect(answer.headers).toMatchObject({ "retry-after": "7", "anthropic-ratelimit-unified-status": "rejected" });
    expect(answer.headers["set-cookie"]).toBeUndefined();
    expect(requests(entries)[0]).toMatchObject({ allowed: true, status: 429, completed: false, upstreamError: "rate_limit_error: slow down" });
  });

  it("keeps the message of a refused secret out of its log: the provider quotes the key in it", async () => {
    const { call, entries } = await gateway({}, { status: 401, headers: { "content-type": "application/json" }, body: '{"error":{"type":"authentication_error","message":"Incorrect API key provided: sk-abc***xyz"}}' });
    await call(ask());

    expect(requests(entries)[0]).toMatchObject({ status: 401, upstreamError: "authentication_error" });
    expect(JSON.stringify(entries)).not.toContain("sk-abc");
  });

  it.each([
    ["an annex model, whatever its effort", ask({ model: "claude-haiku-5-5", output_config: { effort: "low" } })],
    ["the declared model with no effort shown", ask({ output_config: undefined })],
    ["a content block that only a client tool reads as a URL", ask({ messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t", name: "Bash", input: { source: { type: "url" } } }] }] })],
  ])("relays %s", async (_, body) => {
    const { call, received } = await gateway();

    expect((await call(body)).status).toBe(200);
    expect(received).toHaveLength(1);
  });

  it.each([
    ["another model", ask({ model: "claude-opus-5-5" }), "model claude-opus-5-5"],
    ["another effort on the declared model", ask({ output_config: { effort: "max" } }), "effort max"],
    ["a thinking budget on the declared model", ask({ thinking: { type: "enabled", budget_tokens: 60000 } }), "thinking budget"],
    ["a fallback model asked of the provider", ask({ fallbacks: [{ model: "claude-opus-5-5" }] }), "field fallbacks"],
    ["a server of tools at the provider", ask({ mcp_servers: [] }), "field mcp_servers"],
    ["a field under another case", ask({ Model: "claude-opus-5-5" }), "field Model"],
    ["an unknown field of the output configuration", ask({ output_config: { effort: "high", Effort: "max" } }), "field output_config.Effort"],
    ["an unknown field of the thinking configuration", ask({ thinking: { type: "adaptive", level: "max" } }), "field thinking.level"],
    ["a web search run by the provider", ask({ tools: [{ type: "web_search_20250305", name: "web_search" }] }), "tool web_search_20250305"],
    ["a tool type under another case", ask({ tools: [{ Type: "web_search_20250305", name: "web_search" }] }), "tool field Type"],
    ["an image the provider would fetch", ask({ messages: [{ role: "user", content: [{ type: "image", source: { type: "url", url: "https://example.com/a.png" } }] }] }), "URL"],
    ["a document the provider would fetch, in a tool result", ask({ messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: [{ type: "document", source: { type: "url", url: "https://example.com/a" } }] }] }] }), "URL"],
    ["a body that is not JSON", "{", "body"],
  ])("refuses %s, without reaching the provider", async (_, body, refusal) => {
    const { call, entries, received } = await gateway();
    const answer = await call(body);

    expect(answer.status).toBe(403);
    expect(received).toEqual([]);
    expect(requests(entries)).toMatchObject([{ allowed: false, refusal: expect.stringContaining(refusal) }]);
  });

  it("refuses a compressed body, which it cannot check", async () => {
    const { call, received } = await gateway();

    expect((await call(ask(), { headers: { "content-encoding": "gzip" } })).status).toBe(403);
    expect(received).toEqual([]);
  });

  it.each([["GET", "/v1/models"], ["POST", "/v1/files"], ["POST", "/v1/messages/batches"], ["POST", "/v1/messages?beta=true&x=1"], ["DELETE", "/v1/messages"]])("refuses %s %s: only the messages routes reach the provider", async (method, path) => {
    const { call, received } = await gateway();

    expect((await call(ask(), { method, path })).status).toBe(403);
    expect(received).toEqual([]);
  });

  it("relays a token count of the declared model", async () => {
    const { call, entries } = await gateway({}, { headers: { "content-type": "application/json" }, body: '{"input_tokens":42}' });
    const { max_tokens: _, stream: __, ...counted } = ask();

    expect((await call(counted, { path: "/v1/messages/count_tokens?beta=true" })).status).toBe(200);
    expect(requests(entries)[0]).toMatchObject({ allowed: true, completed: true });
    expect(requests(entries)[0]).not.toHaveProperty("served");
  });

  it("does not say a stream that stops before its end is complete", async () => {
    const { call, entries } = await gateway({}, { body: event("message_start", { message: { type: "message", model: "claude-sonnet-5-5", usage: { input_tokens: 1, output_tokens: 1 } } }) });
    await call(ask());

    expect(requests(entries)[0]).toMatchObject({ completed: false, served: "claude-sonnet-5-5" });
  });
});
