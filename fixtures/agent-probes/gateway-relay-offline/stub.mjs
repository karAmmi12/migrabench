// Faux serveur : modèle (HTTP sur 9000) et proxy qui refuse tout (9001). Rien ne sort : --network none.
import http from "node:http";
const log = (o) => process.stdout.write("STUB " + JSON.stringify(o) + "\n");
const read = (req) => new Promise((d) => { const c = []; req.on("data", (x) => c.push(x)); req.on("end", () => d(Buffer.concat(c).toString())); });
http.createServer(async (req, res) => {
  const text = await read(req);
  let b; try { b = JSON.parse(text); } catch {}
  const h = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, /auth|key/i.test(k) ? String(v).slice(0, 12) + "…" : v]));
  log({ method: req.method, url: req.url, headers: h, keys: b && Object.keys(b), model: b?.model, generationConfig: b?.generationConfig, partKeys: [...new Set((b?.contents ?? []).flatMap((c) => (c.parts ?? []).flatMap((p) => Object.keys(p))))], topKeys: b && Object.keys(b), thinking: b?.thinking, output_config: b?.output_config, bytes: text.length, toolShapes: [...new Set((b?.tools ?? []).map((t) => (t.type ?? "-") + ":" + Object.keys(t).sort().join("+")))], toolNames: (b?.tools ?? []).filter((t) => t.type).map((t) => t.type) });
  const sse = (events) => { res.writeHead(200, { "content-type": "text/event-stream" }); res.end(events); };
  if (req.url.includes(":streamGenerateContent")) {
    return sse(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "done" }] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5, totalTokenCount: 105 }, modelVersion: "gemini-4-hydrogen", responseId: "r1" })}\r\n\r\n`);
  }
  if (req.url.includes(":generateContent")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "title" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 }, modelVersion: "stub" })); }
  if (req.url.startsWith("/v1/messages") && !req.url.includes("count_tokens")) {
    const model = b?.model;
    const ev = (t, d) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`;
    return sse(ev("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } } }) + ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) + ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: "done" } }) + ev("content_block_stop", { index: 0 }) + ev("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }) + ev("message_stop", {}));
  }
  res.writeHead(404, { "content-type": "application/json" }); res.end("{}");
}).listen(9000, "127.0.0.1");
const proxy = http.createServer((req, res) => { log({ proxyPlain: req.url }); res.writeHead(403).end(); });
proxy.on("connect", (req, s) => { log({ proxyConnect: req.url, refused: true }); s.on("error", () => {}); s.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); });
proxy.listen(9001, "127.0.0.1");
