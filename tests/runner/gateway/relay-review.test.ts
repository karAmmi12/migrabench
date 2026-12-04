// Erreurs trouvées par la revue de spec de #256 : chacune est un contournement
// ou une panne que l'agent pouvait provoquer. Serveurs locaux factices ;
// requêtes construites par la revue.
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

const PATHS = { anthropic: "/v1/messages", openai: "/v1/responses", gemini: "/v1beta/models/m:generateContent" } as const;

async function gateway(api: RelayRules["api"], reply: { status?: number; body?: string; type?: string } = {}) {
  const received: string[] = [];
  const upstream = await listening(
    createServer((incoming, answer) => {
      incoming.resume();
      incoming.on("end", () => {
        received.push(incoming.url ?? "");
        answer.writeHead(reply.status ?? 200, { "content-type": reply.type ?? "application/json" }).end(reply.body ?? "{}");
      });
    }),
  );
  closers.push(upstream);
  const relay: RelayRules = { api, upstream: `http://127.0.0.1:${port(upstream)}`, name: "m", annex: [], effort: "high", credential: { variable: "KEY", header: api === "gemini" ? "x-goog-api-key" : "authorization" } };
  const entries: GatewayEntry[] = [];
  const server = startGateway({ connect: [], relay }, (entry) => entries.push(entry), 0, "127.0.0.1", { KEY: "secret" });
  closers.push(server);
  await new Promise((done) => server.on("listening", done));
  const call = (content: string, path: string = PATHS[api]) =>
    new Promise<{ status: number; text: string }>((done, failed) => {
      const sent = request({ host: "127.0.0.1", port: port(server), method: "POST", path, headers: { "content-length": Buffer.byteLength(content) } }, (answer) => {
        let text = "";
        answer.on("data", (part) => (text += part));
        answer.on("end", () => done({ status: answer.statusCode ?? 0, text }));
      });
      sent.on("error", failed);
      sent.end(content);
    });
  const send = (body: unknown, path?: string) => call(JSON.stringify(body), path);
  return { call, send, entries, received };
}

const HOSTILE = '{"toString":1,"valueOf":1}';
const deep = (depth: number) => `${'{"type":"tool_result","content":['.repeat(depth)}${"]}".repeat(depth)}`;

describe("a request built to kill the gateway, which would buy a relaunch", () => {
  it.each([
    ["anthropic", `{"model":"m","output_config":{"effort":${HOSTILE}},"messages":[]}`],
    ["anthropic", `{"model":"m","tools":[{"type":${HOSTILE}}],"messages":[]}`],
    ["anthropic", `{"model":${HOSTILE},"messages":[]}`],
    ["openai", `{"model":"m","reasoning":{"effort":${HOSTILE}},"input":[]}`],
    ["openai", `{"model":"m","tools":[{"type":${HOSTILE}}],"input":[]}`],
    ["anthropic", `{"model":"m","messages":[{"role":"user","content":[${deep(100_000)}]}]}`],
  ] as const)("is refused by the %s relay, which keeps serving", async (api, content) => {
    const { call, send, entries } = await gateway(api);

    expect((await call(content)).status).toBe(403);
    expect((await send({ model: "m" })).status).toBe(200);
    expect(entries[0]).toMatchObject({ kind: "request", allowed: false });
  });
});

describe("a control the agent could get around", () => {
  it.each([[1], [null], [["LOW"]]])("refuses the thinking level %j of Gemini, which is not the declared one", async (level) => {
    const { send, received } = await gateway("gemini");

    expect((await send({ contents: [], generationConfig: { thinkingConfig: { thinkingLevel: level } } })).status).toBe(403);
    expect(received).toEqual([]);
  });

  it("refuses contents of Gemini that are not a list, which cannot be read", async () => {
    const { send } = await gateway("gemini");

    expect((await send({ contents: { parts: [{ fileData: {} }] } })).status).toBe(403);
  });

  it.each([
    ["a URL inside a document made of content blocks", [{ type: "document", source: { type: "content", content: [{ type: "image", source: { type: "url", url: "https://example.com" } }] } }], "URL"],
    ["a tool of the provider declared inside a message", [{ type: "tool_addition", tool: { type: "web_search_20250305", name: "web_search" } }], "web_search_20250305"],
  ])("refuses %s", async (_, content, refusal) => {
    const { send, entries } = await gateway("anthropic");

    expect((await send({ model: "m", messages: [{ role: "system", content }] })).status).toBe(403);
    expect(entries[0]).toMatchObject({ refusal: expect.stringContaining(refusal) });
  });

  it("relays the result of a search a past turn holds, and arguments of a tool that look like one", async () => {
    const { send } = await gateway("anthropic");

    expect((await send({ model: "m", messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t", name: "Write", input: { type: "web_search_20250305" } }, { type: "web_search_tool_result", tool_use_id: "t", content: [] }] }] })).status).toBe(200);
  });
});

// Relecture ciblée des bloquants : un champ répété donné seul n'était pas lu.
describe("a content of Gemini whose shape hides a file", () => {
  const FILE = { fileData: { fileUri: "https://example.com" } };

  it.each([
    ["parts given as one object", { contents: [{ parts: FILE }] }],
    ["the same in the system instruction", { contents: [], systemInstruction: { parts: FILE } }],
    ["the same in the response of a function", { contents: [{ parts: [{ functionResponse: { parts: FILE } }] }] }],
    ["a content that is a list", { contents: [[{ parts: [FILE] }]] }],
    ["a part that is a list", { contents: [{ parts: [[FILE]] }] }],
  ])("refuses %s", async (_, body) => {
    const { send, received } = await gateway("gemini");

    expect((await send(body)).status).toBe(403);
    expect(received).toEqual([]);
  });

  it("relays a call and the response of a function, as the tool writes them", async () => {
    const { send } = await gateway("gemini");

    expect((await send({ contents: [{ role: "model", parts: [{ functionCall: { name: "f", args: { parts: "x" } } }] }, { role: "user", parts: [{ functionResponse: { name: "f", response: { output: "x" } } }] }] })).status).toBe(200);
  });
});

describe("a tool of the provider the bench does not know yet", () => {
  it.each(["tool_search_tool_regex_20251119", "advisor_20261101"])("is refused in a message by its dated type, %s", async (type) => {
    const { send, received } = await gateway("anthropic");

    expect((await send({ model: "m", messages: [{ role: "system", content: [{ type: "tool_addition", tool: { type, name: "x" } }] }] })).status).toBe(403);
    expect(received).toEqual([]);
  });
});

describe("what comes back from the provider", () => {
  it("never gives the agent the body of a refused secret, where the provider quotes it", async () => {
    const { send } = await gateway("openai", { status: 401, body: '{"error":{"type":"invalid_request_error","message":"Incorrect API key provided: sk-abc***xyz"}}' });
    const answer = await send({ model: "m" });

    expect(answer.status).toBe(401);
    expect(answer.text).not.toContain("sk-abc");
    expect(JSON.parse(answer.text)).toMatchObject({ error: { type: "authentication_error" } });
  });

  it.each(["response.created", "response.incomplete"])("reads the model OpenAI names in a stream that stops at %s", async (event) => {
    const { send, entries } = await gateway("openai", { type: "text/event-stream", body: `data: {"type":"${event}","response":{"model":"other"}}\n\n` });
    await send({ model: "m" });

    expect(entries[0]).toMatchObject({ served: "other", completed: false });
  });
});

describe("the count of the refusals", () => {
  it("says that it stops at its bound, apart for the requests and for the tunnels", async () => {
    const { send, entries } = await gateway("anthropic");
    for (let n = 0; n < 1_005; n++) await send({ model: "other" });

    expect(entries.filter((entry) => entry.kind === "request")).toHaveLength(1_000);
    expect(entries.filter((entry) => entry.kind === "truncated")).toMatchObject([{ of: "request" }]);
  }, 30_000);
});
