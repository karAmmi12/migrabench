// La passerelle du banc (#236, revue de conception validée par Karim le
// 04/12 : A1 à A3) : elle ne laisse passer que la liste d'autorisations de
// l'outil, et journalise chaque tentative. Serveurs locaux factices : aucun
// Docker, aucun réseau extérieur.
import { createServer, request, type Server } from "node:http";
import { connect, createServer as createTcpServer, type AddressInfo, type Server as TcpServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type GatewayEntry, type GatewayRules, startGateway } from "../../../runner/agents/gateway/gateway.ts";

const closers: (Server | TcpServer)[] = [];
afterEach(() => {
  for (const server of closers.splice(0)) {
    (server as Server).closeAllConnections?.();
    server.close();
  }
});

const port = (server: Server | TcpServer) => (server.address() as AddressInfo).port;
const listening = <S extends Server | TcpServer>(server: S) => new Promise<S>((done) => server.listen(0, "127.0.0.1", () => done(server)));

const SSE = [
  'event: response.created\ndata: {"type":"response.created"}\n\n',
  'event: response.completed\ndata: {"type":"response.completed","response":{"model":"gpt-oss:20b","usage":{"input_tokens":11,"output_tokens":7,"total_tokens":18}}}\n\n',
];

async function upstream(): Promise<{ server: Server; seen: string[] }> {
  const seen: string[] = [];
  const server = await listening(
    createServer((incoming, answer) => {
      seen.push(`${incoming.method} ${incoming.url}`);
      if (incoming.url === "/v1/responses") {
        answer.writeHead(200, { "content-type": "text/event-stream" });
        for (const chunk of SSE) answer.write(chunk);
        answer.end();
      } else answer.writeHead(200, { "content-type": "application/json" }).end('{"version":"0.16.2"}');
    }),
  );
  closers.push(server);
  return { server, seen };
}

async function gateway(change: Partial<GatewayRules> = {}, upstreamUrl?: string) {
  const fake = await upstream();
  const entries: GatewayEntry[] = [];
  const rules: GatewayRules = {
    connect: [],
    model: { upstream: upstreamUrl ?? `http://127.0.0.1:${port(fake.server)}`, name: "gpt-oss:20b", annex: [], effort: "high", routes: ["GET /api/version", "GET /api/tags", "POST /v1/responses"] },
    ...change,
  };
  const server = startGateway(rules, (entry) => entries.push(entry), 0, "127.0.0.1");
  closers.push(server);
  await new Promise((done) => server.on("listening", done));
  const call = (method: string, path: string, body?: unknown) =>
    new Promise<{ status: number; text: string }>((done, failed) => {
      const content = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
      const sent = request({ host: "127.0.0.1", port: port(server), method, path, headers: content === undefined ? {} : { "content-length": Buffer.byteLength(content) } }, (answer) => {
        let text = "";
        answer.on("data", (chunk) => (text += chunk));
        answer.on("end", () => done({ status: answer.statusCode ?? 0, text }));
      });
      sent.on("error", failed);
      sent.end(content);
    });
  return { server, call, entries, seen: fake.seen };
}

const ask = (change: Record<string, unknown> = {}) => ({ model: "gpt-oss:20b", reasoning: { effort: "high" }, input: "secret prompt", ...change });
const requests = (entries: GatewayEntry[]) => entries.filter((entry) => entry.kind === "request");

describe("the model API behind the gateway", () => {
  it("relays a request of the declared model and effort, and logs its usage without its content", async () => {
    const { call, entries, seen } = await gateway();
    const answer = await call("POST", "/v1/responses", ask());

    expect(answer.status).toBe(200);
    expect(answer.text).toBe(SSE.join(""));
    expect(seen).toEqual(["POST /v1/responses"]);
    expect(requests(entries)).toMatchObject([{ method: "POST", path: "/v1/responses", model: "gpt-oss:20b", effort: "high", allowed: true, status: 200, completed: true, usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18 } }]);
    expect(JSON.stringify(entries)).not.toContain("secret prompt");
  });

  it.each([
    ["another model, a cloud one included", ask({ model: "gpt-oss:20b-cloud" }), "model"],
    ["another effort", ask({ reasoning: { effort: "low" } }), "effort"],
    ["no effort at all", ask({ reasoning: undefined }), "effort"],
    ["a body that is not JSON", "{", "body"],
    // Revue de spec de #236 : Go lit les clés sans la casse, la dernière gagne.
    ["a second model under another case", ask({ Model: "other:7b" }), "field Model"],
    ["a second effort under another case", ask({ Reasoning: { effort: "low" } }), "field Reasoning"],
    ["a case variant inside the reasoning", ask({ reasoning: { effort: "high", Effort: "low" } }), "field reasoning.Effort"],
    ["the thinking switch of Ollama", ask({ think: false }), "field think"],
  ])("refuses %s, without reaching the model server", async (_, body, refusal) => {
    const { call, entries, seen } = await gateway();
    const answer = await call("POST", "/v1/responses", body);

    expect(answer.status).toBe(403);
    expect(seen).toEqual([]);
    expect(requests(entries)).toMatchObject([{ allowed: false, refusal: expect.stringContaining(refusal) }]);
  });

  it.each([["DELETE", "/api/delete"], ["POST", "/api/pull"], ["POST", "/api/create"], ["POST", "/api/generate"], ["GET", "/v1/responses/../../api/tags"]])("refuses %s %s: only the declared routes reach the server", async (method, path) => {
    const { call, entries, seen } = await gateway();

    expect((await call(method, path, { model: "gpt-oss:20b" })).status).toBe(403);
    expect(seen).toEqual([]);
    expect(requests(entries)[0]).toMatchObject({ allowed: false });
  });

  it("relays the body it has checked, never the bytes of the agent", async () => {
    let received = "";
    const server = await listening(createServer((incoming, answer) => {
      incoming.on("data", (chunk) => (received += chunk));
      incoming.on("end", () => answer.writeHead(200).end("{}"));
    }));
    closers.push(server);
    const { call } = await gateway({}, `http://127.0.0.1:${port(server)}`);
    await call("POST", "/v1/responses", `{"model":"other:7b","model":"gpt-oss:20b","reasoning":{"effort":"high"}}`);

    expect(received).toBe(`{"model":"gpt-oss:20b","reasoning":{"effort":"high"}}`);
  });

  it("bounds what the agent can write in its log", async () => {
    const { call, entries } = await gateway();
    await call("POST", "/v1/responses", ask({ model: "x".repeat(100_000) }));

    expect(JSON.stringify(entries).length).toBeLessThan(5_000);
  });

  it("serves a declared annex model whatever its effort, and any effort when the declared one is the default", async () => {
    const fake = await upstream();
    const { call } = await gateway({ model: { upstream: `http://127.0.0.1:${port(fake.server)}`, name: "gpt-oss:20b", annex: ["small"], effort: "default", routes: ["POST /v1/responses"] } });

    expect((await call("POST", "/v1/responses", ask({ reasoning: undefined }))).status).toBe(200);
    expect((await call("POST", "/v1/responses", ask({ model: "small", reasoning: { effort: "low" } }))).status).toBe(200);
  });

  it("answers 502 and logs the error when the model server does not answer", async () => {
    const dead = await listening(createServer());
    const url = `http://127.0.0.1:${port(dead)}`;
    dead.close();
    const { call, entries } = await gateway({}, url);

    expect((await call("POST", "/v1/responses", ask())).status).toBe(502);
    expect(requests(entries)).toMatchObject([{ allowed: true, status: 502, completed: false, upstreamError: expect.any(String) }]);
  });
});

describe("the connections through the gateway", () => {
  const tunnel = (gatewayPort: number, target: string) =>
    new Promise<string>((done, failed) => {
      const socket = connect(gatewayPort, "127.0.0.1", () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
      let text = "";
      socket.on("data", (chunk) => {
        text += chunk;
        if (text.includes("200") && !text.includes("echo")) socket.write("ping");
        if (text.includes("echo") || text.includes("403")) (socket.destroy(), done(text));
      });
      socket.on("error", failed);
      socket.on("close", () => done(text));
    });

  it("tunnels to a host of the list only, and logs each attempt", async () => {
    const echo = await listening(createTcpServer((socket) => socket.on("data", () => socket.end("echo"))));
    closers.push(echo);
    const target = `127.0.0.1:${port(echo)}`;
    const { server, entries } = await gateway({ connect: [target] });

    expect(await tunnel(port(server), target)).toContain("echo");
    expect(await tunnel(port(server), "api.openai.com:443")).toContain("403");
    expect(entries.filter((entry) => entry.kind === "connect")).toMatchObject([{ target, allowed: true }, { target: "api.openai.com:443", allowed: false }]);
  });

  it("refuses a plain proxy request to another host", async () => {
    const { call, entries } = await gateway();

    expect((await call("GET", "http://example.com/")).status).toBe(403);
    expect(requests(entries)).toMatchObject([{ allowed: false }]);
  });
});
