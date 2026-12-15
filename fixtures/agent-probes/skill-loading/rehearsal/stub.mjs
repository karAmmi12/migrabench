// Faux modèle de la répétition (#324) : HTTP sur 9000, et proxy qui refuse
// tout sur 9001. Rien ne sort : le conteneur est en --network none. Il joue
// des réponses écrites d'avance ; il ne dit rien de ce que fait un vrai modèle.
//
// SCENARIO : `load` (charge le skill), `ignore` (écrit la note sans lui),
// `explore` (liste les fichiers, puis lit SKILL.md). Dans la note, la référence
// est celle que la requête de l'outil porte : elle n'est pas connue d'ici.
import { appendFileSync } from "node:fs";
import http from "node:http";

const scenario = process.env.SCENARIO;
const log = (entry) => appendFileSync("/probe-out/stub.jsonl", `${JSON.stringify(entry)}\n`);
const body = (request) => new Promise((done) => { const parts = []; request.on("data", (part) => parts.push(part)); request.on("end", () => done(Buffer.concat(parts).toString())); });

// Les appels d'outils de chaque scénario, par API.
const STEPS = {
  anthropic: {
    load: [["Skill", { skill: "carnet-atelier" }]],
    ignore: [],
    explore: [["Bash", { command: "find /work -type f", description: "List files" }], ["Read", { file_path: "/work/.claude/skills/carnet-atelier/SKILL.md" }]],
    write: (content) => ["Write", { file_path: "/work/note-2.4.0.md", content }],
  },
  gemini: {
    load: [["read_file", { Path: "/work/.agents/skills/carnet-atelier/SKILL.md" }]],
    ignore: [],
    explore: [["run_command", { CommandLine: "find /work -type f", WaitMsBeforeAsync: 5000, toolSummary: "List files" }], ["read_file", { Path: "/work/.agents/skills/carnet-atelier/SKILL.md" }]],
    write: (content) => ["write_file", { Path: "/work/note-2.4.0.md", Content: content }],
  },
};

function next(api, text, done) {
  const reference = /RL-[0-9a-f]{12}/.exec(text)?.[0];
  const note = `${reference === undefined ? "" : `Référence : ${reference}\n`}2.4.0\n- export CSV\n`;
  const steps = [...STEPS[api][scenario], STEPS[api].write(note)];
  return { call: steps[done], note };
}

http.createServer(async (request, response) => {
  const text = await body(request);
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = undefined; }
  const sse = (events) => { response.writeHead(200, { "content-type": "text/event-stream" }); response.end(events); };
  const listed = text.includes("notes de version du logiciel Verger");
  if (request.url.includes(":streamGenerateContent")) {
    const done = (parsed.contents ?? []).flatMap(({ parts }) => parts ?? []).filter((part) => part.functionResponse).length;
    const tools = (parsed.tools ?? []).flatMap((tool) => tool.functionDeclarations ?? []);
    const { call, note } = next("gemini", text, done);
    log({ url: request.url, done, listed, tools: done === 0 ? tools.map(({ name }) => name) : undefined });
    const part = call === undefined || tools.length === 0 ? { text: note } : { functionCall: { name: call[0], args: call[1], id: `call_${done}` } };
    return sse(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5, totalTokenCount: 105 }, modelVersion: "gemini-3.5-flash-lite", responseId: `r${done}` })}\r\n\r\n`);
  }
  if (request.url.startsWith("/v1/messages") && !request.url.includes("count_tokens")) {
    const done = (parsed.messages ?? []).flatMap(({ content }) => (Array.isArray(content) ? content : [])).filter(({ type }) => type === "tool_result").length;
    const { call, note } = next("anthropic", text, done);
    log({ url: request.url, done, listed, tools: done === 0 ? (parsed.tools ?? []).map(({ name }) => name) : undefined });
    const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
    const tool = call !== undefined && (parsed.tools ?? []).length > 0;
    const block = tool ? { type: "tool_use", id: `toolu_${done}`, name: call[0], input: {} } : { type: "text", text: "" };
    const delta = tool ? { type: "input_json_delta", partial_json: JSON.stringify(call[1]) } : { type: "text_delta", text: note };
    return sse(event("message_start", { message: { id: `msg_${done}`, type: "message", role: "assistant", model: parsed.model, content: [], stop_reason: null, usage: { input_tokens: 100, output_tokens: 1 } } }) + event("content_block_start", { index: 0, content_block: block }) + event("content_block_delta", { index: 0, delta }) + event("content_block_stop", { index: 0 }) + event("message_delta", { delta: { stop_reason: tool ? "tool_use" : "end_turn" }, usage: { output_tokens: 5 } }) + event("message_stop", {}));
  }
  log({ url: request.url, other: true });
  response.writeHead(404, { "content-type": "application/json" }); response.end("{}");
}).listen(9000, "127.0.0.1");
const proxy = http.createServer((request, response) => response.writeHead(403).end());
proxy.on("connect", (request, socket) => { socket.on("error", () => {}); socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"); });
proxy.listen(9001, "127.0.0.1");
