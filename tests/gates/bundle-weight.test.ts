// Poids du bundle (spec de l'étape 4, « Poids du bundle (relevé) ») : chaque
// ressource JS des HAR de l'oracle comptée une fois par l'empreinte de son
// contenu. Les HAR sont de vraies sorties : celles du candidat d'essai
// (tests/fixtures/local-9d1b088/PROVENANCE.md), du candidat de référence
// (tests/fixtures/ci45861318349/PROVENANCE.md) et de la sonde de #130
// (tests/fixtures/probe130-d110270/PROVENANCE.md). Un test qui change un HAR
// part d'une de ces copies et ne change que le champ regardé.
import { describe, expect, it } from "vitest";
import { weighBundle } from "../../gates/bundle-weight.ts";
import type { Har } from "../../gates/witness-value.ts";
import { readJsonFixture } from "../real-fixtures.ts";

const TRIAL = "local-9d1b088/oracle-artifacts/20261127T125438Z-9d1b088-trial-candidates-claude-code-20261126-candidate/oracle";
const REFERENCE = "ci45861318349/oracle-artifacts/20261126T164430Z-0d2eb7a-reference-candidate/oracle";
const trial = (scenario: string) => ({ scenario, har: readJsonFixture<Har>(`${TRIAL}/${scenario}/scenario.har`) });
const reference = (scenario: string) => ({ scenario, har: readJsonFixture<Har>(`${REFERENCE}/${scenario}/scenario.har`) });

// Empreinte du bundle du candidat d'essai, relevée sur la copie par
// `shasum -a 256` du corps décodé (voir PROVENANCE.md).
const TRIAL_BUNDLE_SHA256 = "sha256:59fe9cbaebed";

describe("weighBundle, on the trial candidate", () => {
  it("counts the bundle loaded by two scenarios once, with its transferred and decompressed bytes", () => {
    const weight = weighBundle([trial("remise-receipt-agent-chromium"), trial("search-search-status-chromium")]);
    expect(weight.examined).toBe(1);
    expect(weight.values).toEqual({ hars: 2, jsEntries: 2, transferredBytes: 229473, decompressedBytes: 229473, unreadBodies: 0 });
    expect(weight.findings).toHaveLength(1);
    expect(weight.findings[0]).toMatchObject({ url: "http://127.0.0.1:8100/assets/index-I9g1PzZt.js", transferredBytes: 229473, decompressedBytes: 229473, entries: 2 });
    expect(weight.findings[0]).toHaveProperty("sha256", expect.stringMatching(new RegExp(`^${TRIAL_BUNDLE_SHA256}`)));
  });

  it("reads the transferred bytes in bodySize and the decompressed bytes in content.size", () => {
    const scenario = trial("search-search-status-chromium");
    const bundle = scenario.har.log.entries.find(({ request }) => request.url.endsWith(".js"));
    if (bundle === undefined) throw new Error("the copy has no bundle");
    // Corps compressé : la taille sur le fil diffère de la taille décodée
    // (sonde de #130 : `/gzip-text`, `bodySize` 66, `content.size` 35).
    bundle.response.bodySize = 61_000;
    expect(weighBundle([scenario]).values).toMatchObject({ transferredBytes: 61_000, decompressedBytes: 229473 });
  });

  it("counts two URLs that serve the same content once", () => {
    const scenario = trial("search-search-status-chromium");
    const bundle = scenario.har.log.entries.find(({ request }) => request.url.endsWith(".js"));
    if (bundle === undefined) throw new Error("the copy has no bundle");
    scenario.har.log.entries.push({ ...bundle, request: { ...bundle.request, url: "http://127.0.0.1:8100/assets/copy.js" } });
    expect(weighBundle([scenario])).toMatchObject({ examined: 1, values: { jsEntries: 2, decompressedBytes: 229473 } });
  });

  it("counts two different contents twice", () => {
    const scenario = trial("search-search-status-chromium");
    const bundle = scenario.har.log.entries.find(({ request }) => request.url.endsWith(".js"));
    if (bundle === undefined) throw new Error("the copy has no bundle");
    const text = "console.log(1);";
    scenario.har.log.entries.push({ ...bundle, request: { ...bundle.request, url: "http://127.0.0.1:8100/assets/other.js" }, response: { ...bundle.response, bodySize: text.length, content: { ...bundle.response.content, size: text.length, text } } });
    expect(weighBundle([scenario])).toMatchObject({ examined: 2, values: { transferredBytes: 229473 + 15, decompressedBytes: 229473 + 15 } });
  });

  it("does not hash a JS response whose body the HAR did not keep, and reports it", () => {
    const scenario = trial("search-search-status-chromium");
    const bundle = scenario.har.log.entries.find(({ request }) => request.url.endsWith(".js"));
    if (bundle === undefined) throw new Error("the copy has no bundle");
    // Forme d'un corps jamais lu (sonde de #130) : `size: -1`, `bodySize: -1`, sans `text`.
    bundle.response.bodySize = -1;
    bundle.response.content = { size: -1 } as typeof bundle.response.content;
    const weight = weighBundle([scenario]);
    expect(weight).toMatchObject({ examined: 0, values: { jsEntries: 1, unreadBodies: 1, transferredBytes: 0, decompressedBytes: 0 } });
    expect(weight.findings).toEqual([{ scenario: "search-search-status-chromium", url: "http://127.0.0.1:8100/assets/index-I9g1PzZt.js", unread: true }]);
  });
});

describe("weighBundle, on the reference candidate", () => {
  it("finds no JS resource: the relayed legacy serves none", () => {
    const weight = weighBundle(["remise-receipt-agent-chromium", "search-search-empty-form-chromium", "sheet-sheet-save-brouillon-chromium"].map(reference));
    expect(weight).toEqual({ examined: 0, findings: [], values: { hars: 3, jsEntries: 0, transferredBytes: 0, decompressedBytes: 0, unreadBodies: 0 } });
  });
});

describe("weighBundle, JS media types", () => {
  it("takes a JS resource by the media type of its response, whatever its URL", () => {
    const scenario = trial("search-search-status-chromium");
    const bundle = scenario.har.log.entries.find(({ request }) => request.url.endsWith(".js"));
    if (bundle === undefined) throw new Error("the copy has no bundle");
    const type = bundle.response.headers.find(({ name }) => name.toLowerCase() === "content-type");
    if (type === undefined) throw new Error("the copy has no Content-Type");
    type.value = "application/json; charset=utf-8";
    expect(weighBundle([scenario]).examined).toBe(0);
    type.value = "application/javascript";
    expect(weighBundle([scenario]).examined).toBe(1);
  });
});
