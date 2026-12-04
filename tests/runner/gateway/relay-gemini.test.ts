// Le relais de la passerelle vers l'API Gemini, pour Antigravity CLI (#256 ;
// revue de conception validée par Karim le 04/12 : A1 à A5, B2, C1 à C3).
// Serveurs locaux factices : aucun Docker, aucun réseau extérieur.
//
// FIXTURES CONSTRUITES d'après les sondes hors réseau du 04/12 (commit
// 6e268ca, Antigravity CLI 1.5.24 : route, champs du corps, `thinkingConfig`,
// outils `functionDeclarations`) ; les réponses sont inventées. Le run de
// contrôle les confirme.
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

const chunk = (change: object) => `data: ${JSON.stringify(change)}\r\n\r\n`;
const USAGE = { promptTokenCount: 100, candidatesTokenCount: 5, totalTokenCount: 105 };
const STREAM = chunk({ candidates: [{ content: { parts: [{ text: "do" }] } }], modelVersion: "gemini-4-hydrogen" }) + chunk({ candidates: [{ content: { parts: [{ text: "ne" }] }, finishReason: "STOP" }], usageMetadata: USAGE, modelVersion: "gemini-4-hydrogen" });
const SECRET = "real-gemini-key";
const PATH = "/v1beta/models/gemini-4-hydrogen:streamGenerateContent?alt=sse";

async function gateway(reply: { status?: number; body?: string } = {}) {
  const received: { url: string; headers: IncomingHttpHeaders }[] = [];
  const upstream = await listening(
    createServer((incoming, answer) => {
      incoming.resume();
      incoming.on("end", () => {
        received.push({ url: incoming.url ?? "", headers: incoming.headers });
        answer.writeHead(reply.status ?? 200, { "content-type": "text/event-stream" });
        answer.end(reply.body ?? STREAM);
      });
    }),
  );
  closers.push(upstream);
  const relay: RelayRules = { api: "gemini", upstream: `http://127.0.0.1:${port(upstream)}`, name: "gemini-4-hydrogen", annex: ["gemini-4-neon"], effort: "high", credential: { variable: "GEMINI_API_KEY", header: "x-goog-api-key" } };
  const entries: GatewayEntry[] = [];
  const server = startGateway({ connect: [], relay }, (entry) => entries.push(entry), 0, "127.0.0.1", { GEMINI_API_KEY: SECRET });
  closers.push(server);
  await new Promise((done) => server.on("listening", done));
  const call = (body: unknown, path = PATH) =>
    new Promise<{ status: number; text: string }>((done, failed) => {
      const content = JSON.stringify(body);
      const sent = request({ host: "127.0.0.1", port: port(server), method: "POST", path, headers: { "content-type": "application/json", "x-goog-api-key": "fake-key-of-the-agent", authorization: "Bearer x", "content-length": Buffer.byteLength(content) } }, (answer) => {
        let text = "";
        answer.on("data", (part) => (text += part));
        answer.on("end", () => done({ status: answer.statusCode ?? 0, text }));
      });
      sent.on("error", failed);
      sent.end(content);
    });
  return { call, entries, received };
}

const ask = (change: Record<string, unknown> = {}) => ({
  contents: [{ role: "user", parts: [{ text: "secret prompt" }] }],
  generationConfig: { maxOutputTokens: 65536, thinkingConfig: { includeThoughts: true, thinkingLevel: "HIGH" } },
  systemInstruction: { parts: [{ text: "system" }] },
  tools: [{ functionDeclarations: [{ name: "run_command" }] }],
  ...change,
});
const thinking = (config: object) => ask({ generationConfig: { thinkingConfig: config } });
const requests = (entries: GatewayEntry[]) => entries.filter((entry) => entry.kind === "request");

describe("the relay to the Gemini API", () => {
  it("reads the model in the path and the effort in the thinking configuration, and logs the version that answers", async () => {
    const { call, entries, received } = await gateway();
    const answer = await call(ask());

    expect(answer).toEqual({ status: 200, text: STREAM });
    expect(received[0]!.url).toBe(PATH);
    expect(received[0]!.headers["x-goog-api-key"]).toBe(SECRET);
    expect(received[0]!.headers.authorization).toBeUndefined();
    expect(requests(entries)).toMatchObject([{ model: "gemini-4-hydrogen", effort: "high", allowed: true, completed: true, served: "gemini-4-hydrogen", usage: USAGE }]);
    expect(JSON.stringify(entries)).not.toContain("secret prompt");
  });

  it.each([
    ["an annex model, whatever its effort", thinking({ thinkingLevel: "LOW" }), "/v1beta/models/gemini-4-neon:generateContent"],
    ["the declared model with no level shown", ask({ generationConfig: {} }), PATH],
    ["a token count", { contents: [] }, "/v1beta/models/gemini-4-hydrogen:countTokens"],
  ])("relays %s", async (_, body, path) => {
    const { call, received } = await gateway();

    expect((await call(body, path)).status).toBe(200);
    expect(received).toHaveLength(1);
  });

  it.each([
    ["another model", ask(), "/v1beta/models/gemini-4-argon:streamGenerateContent?alt=sse", "model gemini-4-argon"],
    ["the slug of the tool, which is not a model of the API", ask(), "/v1beta/models/gemini-4-hydrogen-high:generateContent", "model gemini-4-hydrogen-high"],
    ["another level on the declared model", thinking({ thinkingLevel: "LOW" }), PATH, "effort low"],
    ["a thinking budget on the declared model", thinking({ thinkingBudget: 32000 }), PATH, "thinking budget"],
    ["the snake case spelling of the configuration", ask({ generation_config: {} }), PATH, "field generation_config"],
    ["a snake case level", thinking({ thinking_level: "LOW" }), PATH, "field generationConfig.thinkingConfig.thinking_level"],
    ["a search run by Google", ask({ tools: [{ googleSearch: {} }] }), PATH, "tool googleSearch"],
    ["a URL context beside functions", ask({ tools: [{ functionDeclarations: [], urlContext: {} }] }), PATH, "tool urlContext"],
    ["a file Google would fetch", ask({ contents: [{ parts: [{ fileData: { fileUri: "https://example.com/a" } }] }] }), PATH, "URL"],
    ["a file in the snake case spelling", ask({ contents: [{ parts: [{ file_data: { file_uri: "https://example.com/a" } }] }] }), PATH, "URL"],
    ["a second request nested in a token count", { generateContentRequest: ask() }, "/v1beta/models/gemini-4-hydrogen:countTokens", "field generateContentRequest"],
    ["a key in the query", ask(), `${PATH}&key=x`, "route"],
    ["the upload of a file", ask(), "/upload/v1beta/files", "route"],
  ])("refuses %s, without reaching Google", async (_, body, path, refusal) => {
    const { call, entries, received } = await gateway();
    const answer = await call(body, path);

    expect(answer.status).toBe(403);
    expect(JSON.parse(answer.text)).toMatchObject({ error: { code: 403, status: "PERMISSION_DENIED" } });
    expect(received).toEqual([]);
    expect(requests(entries)).toMatchObject([{ allowed: false, refusal: expect.stringContaining(refusal) }]);
  });

  it("logs the quota error Google answers", async () => {
    const { call, entries } = await gateway({ status: 429, body: '{"error":{"code":429,"message":"quota","status":"RESOURCE_EXHAUSTED"}}' });
    await call(ask());

    expect(requests(entries)[0]).toMatchObject({ status: 429, completed: false, upstreamError: "RESOURCE_EXHAUSTED: quota" });
  });
});
