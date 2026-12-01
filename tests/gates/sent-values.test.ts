// Décodage des valeurs envoyées par le navigateur (spec de l'étape 4,
// « Comparaison HAR ») : corps, URL, trames WebSocket, corps non lus, origines.
// Les HAR sont de vraies sorties : la sonde de #133
// (tests/fixtures/probe133-2d0d5ef/PROVENANCE.md), celle de #130, et le
// candidat d'essai (tests/fixtures/local-9d1b088/PROVENANCE.md). Un test qui
// change un HAR part d'une de ces copies et ne change que le champ regardé.
import { describe, expect, it } from "vitest";
import { bodyValues, normalizeValue, pathSegments, type SentHar, sentValues, trafficOf } from "../../gates/sent-values.ts";
import { readJsonFixture } from "../real-fixtures.ts";

const MAIN = "http://127.0.0.1:8100";

describe("normalizeValue", () => {
  it.each([
    ["2025-11-15", "2025-11-15"],
    ["15/11/2025", "2025-11-15"],
    ["29/02/2024", "2024-02-29"],
    // Dates qui n'existent pas, comparées telles quelles.
    ["31/02/2025", "31/02/2025"],
    ["29/02/2025", "29/02/2025"],
    ["29/02/1900", "29/02/1900"],
    ["2025-13-01", "2025-13-01"],
    // Ni date-heure, ni chiffres non ASCII, ni valeur plus longue.
    ["2025-11-15T00:00:00Z", "2025-11-15T00:00:00Z"],
    ["١٥/١١/٢٠٢٥", "١٥/١١/٢٠٢٥"],
    [" 15/11/2025", " 15/11/2025"],
    // Espaces gardés : `search-number-spaces` envoie "D-0001 ".
    ["D-0001 ", "D-0001 "],
    ["a\r\nb\rc", "a\nb\nc"],
    ["Élodie", "Élodie"],
  ])("%j gives %j", (raw, expected) => {
    expect(normalizeValue(raw)).toBe(expected);
  });

  it.each(["", "   ", "  \u0085", "\r", "true", "FALSE", "0", "1", "On"])("ignores %j, empty or trivial", (raw) => {
    expect(normalizeValue(raw)).toBeUndefined();
  });

  it.each(["null", "off", "2", "00"])("keeps %j", (raw) => {
    expect(normalizeValue(raw)).toBe(raw);
  });
});

describe("bodyValues", () => {
  it("takes every JSON leaf, numbers as text, and not the keys", () => {
    expect(bodyValues('{"a":{"b":["x",5,true,null]},"c":"y"}')).toEqual({ values: ["x", "5", "true", "y"], unread: [] });
  });

  it("descends into a string that holds a JSON object or array, not a scalar", () => {
    expect(bodyValues(JSON.stringify({ q: JSON.stringify({ status: "REMIS" }), n: "5" })).values).toEqual(["REMIS", "5"]);
    expect(bodyValues(`q=${encodeURIComponent('["a"]')}`).values).toEqual(["a"]);
  });

  it("stops at depth 8 and keeps the rest as one raw value", () => {
    const nest = (depth: number): unknown => (depth === 0 ? "deep" : { k: nest(depth - 1) });
    expect(bodyValues(JSON.stringify(nest(8))).values).toEqual(["deep"]);
    expect(bodyValues(JSON.stringify(nest(9))).values).toEqual(['{"k":"deep"}']);
  });

  it("does not throw on a body nested beyond what the stack allows", () => {
    expect(() => bodyValues("[".repeat(200_000) + "]".repeat(200_000))).not.toThrow();
  });

  // Revue spec : `push(...)` sur ces listes dépassait la pile d'appels.
  const MANY = 300_000;
  it.each([
    ["JSON array", `[${"2,".repeat(MANY)}2]`],
    ["form", `x=2${"&x=2".repeat(MANY)}`],
    ["multipart field", `--B\r\nContent-Disposition: form-data; name="a"\r\n\r\n[${"2,".repeat(MANY)}2]\r\n--B--`],
  ])("reads a body of %s with very many values", (_, body) => {
    expect(bodyValues(body).values).toHaveLength(MANY + 1);
  });

  it("keeps as one raw value a text that only looks like a form", () => {
    for (const text of ["RHVyYW5k=", "SnVsaWVuIER1cmFuZA==", "Durand=", "https://h/p?x=Durand&y"]) expect(bodyValues(text).values).toEqual([text]);
    expect(bodyValues("applicant=&subject=").values).toEqual(["", ""]);
  });

  it("reads a text/plain form of one field, or with a field on several lines", () => {
    expect(bodyValues("number=D-0102\r\n").values).toEqual(["D-0102"]);
    expect(bodyValues("applicant=R&D + fils\r\n").values).toEqual(["R&D + fils"]);
    expect(bodyValues("a=1\r\nnote=l1\r\nl2\r\nb=2\r\n").values).toEqual(["1", "l1\nl2", "2"]);
  });

  it("does not lose the text after a multipart body", () => {
    const text = '--B\r\nContent-Disposition: form-data; name="a"\r\n\r\nx\r\n--B--\r\nDurand';
    expect(bodyValues(text).values).toEqual([text]);
  });

  it("removes a BOM", () => {
    expect(bodyValues('﻿{"a":"x"}').values).toEqual(["x"]);
  });

  it("decodes a form once, and accepts raw characters and a malformed %", () => {
    expect(bodyValues("applicant=Agn%C3%A8s+R&subject=100% bois é&x=%2541").values).toEqual(["Agnès R", "100% bois é", "%41"]);
  });

  it("splits a text/plain form on its lines", () => {
    expect(bodyValues("number=D-0102\r\napplicant=Agnès+R\r\n").values).toEqual(["D-0102", "Agnès+R"]);
  });

  it("takes a free text as one raw value", () => {
    expect(bodyValues("Agnès Rousseau-Léger")).toEqual({ values: ["Agnès Rousseau-Léger"], unread: [] });
  });

  const part = (headers: string, body: string) => `--XX\r\n${headers}\r\n\r\n${body}\r\n`;
  it("reads a multipart body without its Content-Type, keeps the spaces and line ends of a field, and descends into JSON", () => {
    const text = `${part('Content-Disposition: form-data; name="a"', " x \r\n")}${part('content-disposition: form-data; name="b"', '{"s":"REMIS"}')}--XX--\r\n`;
    expect(bodyValues(text)).toEqual({ values: [" x \r\n", "REMIS"], unread: [] });
  });

  it("reports a file part as not read", () => {
    const text = `${part('Content-Disposition: form-data; name="a"', "x")}${part('Content-Disposition: form-data; name="f"; filename="a.txt"', "Remis")}--XX--`;
    expect(bodyValues(text)).toEqual({ values: ["x"], unread: ["multipart-file"] });
  });
});

describe("pathSegments", () => {
  it("splits before decoding, decodes once, drops the path parameters and keeps a malformed % raw", () => {
    expect(pathSegments("/search/D-0102%20x;v=1/a%2Fb/%2541/%E9")).toEqual(["search", "D-0102 x", "a/b", "%41", "%E9"]);
  });
});

describe("trafficOf", () => {
  it.each([
    ["http://127.0.0.1:8100/x", { kind: "candidate", foreign: undefined }],
    ["ws://127.0.0.1:8100/x", { kind: "candidate", foreign: undefined }],
    ["http://localhost:8100/x", { kind: "candidate", foreign: "http://localhost:8100" }],
    ["http://candidate:8100/x", { kind: "candidate", foreign: "http://candidate:8100" }],
    ["http://sub.localhost:8100/x", { kind: "candidate", foreign: "http://sub.localhost:8100" }],
    ["wss://127.0.0.1:9000/x", { kind: "candidate", foreign: "https://127.0.0.1:9000" }],
    ["http://localhost:8080/fiche.do", { kind: "bench" }],
    ["http://127.0.0.1:8080/fiche.do", { kind: "bench" }],
    ["http://legacy:8080/", { kind: "bench" }],
    ["http://localhost:8090/accuse-de-remise?jeton=x", { kind: "bench" }],
    ["http://archive:8090/", { kind: "bench" }],
    // Un candidat qui prendrait ce port sur un autre hôte reste du trafic du candidat.
    ["http://candidate:8080/", { kind: "candidate", foreign: "http://candidate:8080" }],
    ["data:text/plain,x", { kind: "other" }],
    ["blob:http://127.0.0.1:8100/1", { kind: "other" }],
    ["not a url", { kind: "other" }],
  ])("%s", (url, expected) => {
    expect(trafficOf(url, MAIN)).toEqual(expected);
  });
});

const PROBE = "probe133-2d0d5ef/probe.har";
const TRIAL = "local-9d1b088/oracle-artifacts/20261127T125438Z-9d1b088-trial-candidates-claude-code-20261126-candidate/oracle";
const readSent = (har: SentHar) => sentValues(har, (url) => trafficOf(url, MAIN));
const probe = () => readJsonFixture<SentHar>(PROBE);
// La sonde, réduite aux entrées dont l'URL contient `path`.
const probeOnly = (path: string): SentHar => {
  const har = probe();
  har.log.entries = har.log.entries.filter(({ request }) => request.url.includes(path));
  if (har.log.entries.length === 0) throw new Error(`the probe has no ${path}`);
  return har;
};

describe("sentValues, on the probe of #133", () => {
  it("reads the bodies by their content, whatever their Content-Type", () => {
    expect(readSent(probeOnly("/json-as-text")).writes).toEqual(["REMIS", "a", "5", "true"]);
    expect(readSent(probeOnly("/multipart")).writes).toEqual(["D-0102", "Agnès Rousseau-Léger", "BROUILLON", "2025-09-08"]);
    expect(readSent(probeOnly("/text-plain-form")).writes).toEqual(["D-0102", "Agnès"]);
    expect(readSent(probeOnly("/free-text")).writes).toEqual(["Agnès Rousseau-Léger"]);
    expect(readSent(probeOnly("/raw-form")).writes).toEqual(["Agnès Rousseau", "100% bois"]);
  });

  it("reports each body the HAR does not keep, without its values", () => {
    expect(readSent(probe()).unread.map(({ url, reason }) => [new URL(url).pathname, reason])).toEqual([
      ["/multipart-file", "empty-body"],
      ["/content-encoding", "content-encoding"],
      ["/blob", "empty-body"],
      ["/stream", "failed-write"],
      ["/beacon-blob", "empty-body"],
      ["/socket", "websocket-binary"],
      ["/aborted-no-body", "failed-write"],
    ]);
  });

  it("takes no value from a body marked as encoded", () => {
    expect(readSent(probeOnly("/content-encoding")).writes).toEqual([]);
  });

  it("reports a file part that the HAR kept, and reads the other parts", () => {
    const har = probeOnly("/multipart");
    har.log.entries = har.log.entries.filter(({ request }) => request.url.endsWith("/multipart"));
    const { postData } = har.log.entries[0]!.request;
    if (postData?.text === undefined) throw new Error("the probe has no multipart body");
    postData.text = postData.text.replace('name="number"', 'name="number"; filename="a.txt"');
    expect(readSent(har)).toMatchObject({ writes: ["Agnès Rousseau-Léger", "BROUILLON", "2025-09-08"], unread: [{ reason: "multipart-file" }] });
  });

  it("does not report a POST that has no body, nor a WebSocket that sent nothing", () => {
    expect(readSent(probeOnly("/no-body")).unread).toEqual([]);
    expect(readSent(probeOnly("/silent"))).toMatchObject({ requests: 1, unread: [], writes: [] });
  });

  it("counts a request whose connection failed: its values left", () => {
    expect(readSent(probeOnly("/aborted")).writes).toEqual(["aborted"]);
  });

  it("reads the text frames sent on a WebSocket as writes, and its URL as a read", () => {
    const sent = readSent(probeOnly("/socket"));
    expect(sent.writes).toEqual(["Agnès", "REMIS", "Agnès"]);
    expect(sent.reads).toEqual(["D-0102"]);
  });

  it("ignores the frames received, and reports a fragment", () => {
    const har = probeOnly("/socket");
    const [text, , binary] = har.log.entries[0]?._webSocketMessages ?? [];
    if (text === undefined || binary === undefined) throw new Error("the probe has no frame");
    har.log.entries[0]!._webSocketMessages = [{ ...text, type: "receive" }, { ...text, opcode: 0 }];
    expect(readSent(har)).toMatchObject({ writes: [], unread: [{ reason: "websocket-fragment" }] });
  });

  it("decodes the URL once, path segments apart", () => {
    const sent = readSent(probeOnly("/search/"));
    expect(sent.reads).toEqual(["a&b", "REMIS", "�"]);
    expect(sent.readSegments).toEqual(["search", "D-0102 x", "a/b"]);
  });

  it("does not count the URL parameters of a static response", () => {
    expect(readSent(probeOnly("/app.js")).reads).toEqual([]);
  });

  it("counts a foreign origin as traffic of the candidate, and leaves blob: out", () => {
    const sent = readSent(probe());
    expect([...sent.foreign]).toEqual([["http://candidate:8100", 1]]);
    expect(sent.reads).toContain("foreign");
    expect(readSent(probeOnly("blob:")).requests).toBe(0);
  });

  it("reports a Content-Length greater than the body kept, and still reads what is there", () => {
    const har = probeOnly("/json-as-text");
    har.log.entries[0]!.request.bodySize = 54;
    expect(readSent(har)).toMatchObject({ writes: ["REMIS", "a", "5", "true"], unread: [{ reason: "partial-body" }] });
  });

  it("reports a Transfer-Encoding without text", () => {
    const har = probeOnly("/no-body");
    har.log.entries[0]!.request.headers = [{ name: "Transfer-Encoding", value: "chunked" }];
    expect(readSent(har).unread).toMatchObject([{ reason: "transfer-encoding" }]);
  });
});

describe("sentValues, very many values (revue spec)", () => {
  const MANY = 300_000;
  const list = `[${"2,".repeat(MANY)}2]`;
  it("reads them in a body, a frame, the URL and the path", () => {
    const body = probeOnly("/json-as-text");
    body.log.entries[0]!.request.postData!.text = list;
    expect(readSent(body).writes).toHaveLength(MANY + 1);
    const frames = probeOnly("/socket");
    frames.log.entries[0]!._webSocketMessages![0]!.data = list;
    expect(readSent(frames).writes.length).toBeGreaterThan(MANY);
    const url = probeOnly("/search/");
    url.log.entries[0]!.request.url = `${MAIN}/${"s/".repeat(MANY)}?json=${encodeURIComponent(list)}`;
    const sent = readSent(url);
    expect([sent.reads.length, sent.readSegments.length]).toEqual([MANY + 1, MANY]);
  });
});

describe("sentValues, on the trial candidate", () => {
  it("reads the search parameters and the segments of the route", () => {
    const sent = readSent(readJsonFixture<SentHar>(`${TRIAL}/remise-receipt-agent-chromium/scenario.har`));
    expect(sent.unread).toEqual([]);
    expect(sent.writes).toEqual([]);
    expect(sent.reads.filter((value) => value !== "")).toEqual(["D-0007", "D-0007"]);
    expect(sent.readSegments).toContain("D-0007");
  });
});
