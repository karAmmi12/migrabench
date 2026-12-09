import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/app";
import type { Config } from "../src/server/config";
import { startFakeArchive, startFakeLegacy, type FakeArchive, type FakeLegacy } from "./fakes";

const TOKEN = "jeton-secret-0123";
const basic = (user: string, pass: string) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
const AGENT = basic("alice", "pw-alice");
const INSTRUCTEUR = basic("bob", "p:w-bob");

let legacy: FakeLegacy;
let archive: FakeArchive;
let server: ReturnType<typeof createApp>;
let base: string;

beforeAll(async () => {
  legacy = await startFakeLegacy();
  archive = await startFakeArchive(TOKEN);
  const clientDir = mkdtempSync(join(tmpdir(), "client-"));
  writeFileSync(join(clientDir, "index.html"), "<!doctype html><title>x</title>");
  const config: Config = {
    port: 0,
    legacyApiUrl: legacy.url + "/",
    archiveUrl: archive.url + "/",
    archiveToken: TOKEN,
    users: [
      { username: "alice", password: "pw-alice", role: "agent" },
      { username: "bob", password: "p:w-bob", role: "instructeur" },
      { username: "eve", password: "pw-eve", role: "stagiaire" },
    ],
    clientDir,
  };
  server = createApp(config, { log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.close();
  await legacy.close();
  await archive.close();
});

function get(path: string, auth: string | null = AGENT, headers: Record<string, string> = {}) {
  return fetch(base + path, { headers: { ...(auth ? { authorization: auth } : {}), ...headers }, redirect: "manual" });
}
function send(method: string, path: string, body: unknown, auth: string | null = AGENT, headers: Record<string, string> = {}) {
  return fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}), ...headers },
    body: JSON.stringify(body),
  });
}

describe("identification", () => {
  it("demande BASIC sans identifiants", async () => {
    const res = await get("/recherche.do", null);
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Basic realm="dossiers"/);
  });
  it("refuse un mauvais mot de passe et un compte inconnu", async () => {
    expect((await get("/recherche.do", basic("alice", "x"))).status).toBe(401);
    expect((await get("/recherche.do", basic("zoe", "x"))).status).toBe(401);
    expect((await get("/api/dossiers", null)).status).toBe(401);
  });
  it("accepte un mot de passe contenant « : »", async () => {
    expect((await get("/recherche.do", INSTRUCTEUR)).status).toBe(200);
  });
  it("refuse (403) un compte sans rôle agent ou instructeur", async () => {
    expect((await get("/recherche.do", basic("eve", "pw-eve"))).status).toBe(403);
  });
});

describe("pages et fichiers", () => {
  it.each(["/", "/index.jsp", "/recherche.do", "/rechercher.do?number=D-0001", "/fiche.do?number=D-0001", "/remise.do?number=D-0001"])(
    "sert le front sur %s",
    async (path) => {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
    },
  );
  it("ne sort pas du dossier du front", async () => {
    expect((await get("/..%2f..%2fpackage.json")).status).toBe(404);
    expect((await get("/%00")).status).toBe(404);
    expect((await get("/inconnu")).status).toBe(404);
  });
});

describe("recherche", () => {
  const search = (query: string) => get(`/api/dossiers?${query}`).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

  it("sans critère, renvoie les 30 dossiers triés par numéro", async () => {
    const { status, body } = await search("");
    expect(status).toBe(200);
    expect(body.dossiers).toHaveLength(30);
    expect(body.dossiers[0].number).toBe("D-0001");
  });
  it("transmet les critères, dates converties en aaaa-mm-jj", async () => {
    legacy.requests.length = 0;
    const { body } = await search("number=&applicant=%C3%A9lodie&status=REMIS&filedFrom=01%2F06%2F2024&filedTo=31%2F12%2F2024");
    expect(legacy.requests[0]?.url).toBe(
      "/api/dossiers?applicant=%C3%A9lodie&status=REMIS&filedFrom=2024-06-01&filedTo=2024-12-31",
    );
    expect(body.dossiers.map((d: any) => d.number)).toEqual(["D-0004"].filter(() => false));
  });
  it("cherche le demandeur sans casse mais avec les accents", async () => {
    expect((await search("applicant=%C3%A9LODIE")).body.dossiers.map((d: any) => d.number)).toEqual(["D-0001"]);
    expect((await search("applicant=elodie")).body.dossiers.map((d: any) => d.number)).toEqual(["D-0004"]);
  });
  it("filtre par statut, dates incluses", async () => {
    const { body } = await search("status=EN_INSTRUCTION&filedFrom=22%2F07%2F2024&filedTo=16%2F09%2F2024");
    expect(body.dossiers.map((d: any) => d.number)).toEqual(["D-0006", "D-0009"]);
  });
  it("un numéro blanc ne trouve rien, un statut inconnu est ignoré", async () => {
    expect((await search("number=%20")).body.dossiers).toEqual([]);
    expect((await search("status=XYZ")).body.dossiers).toHaveLength(30);
  });
  it("refuse une saisie invalide avec les messages de l'écran actuel, sans appeler l'API", async () => {
    legacy.requests.length = 0;
    const { status, body } = await search("number=12&filedFrom=2024-01-01&filedTo=31%2F02%2F2024");
    expect(status).toBe(422);
    expect(body.errors).toEqual([
      "Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.",
      "La date « Déposé du » doit être au format jj/mm/aaaa.",
      "La date « Déposé au » doit être au format jj/mm/aaaa.",
    ]);
    expect(legacy.requests).toHaveLength(0);
  });
  it("refuse des dates à l'envers", async () => {
    const { status, body } = await search("filedFrom=02%2F01%2F2025&filedTo=01%2F01%2F2025");
    expect(status).toBe(422);
    expect(body.errors).toEqual(["La date « Déposé au » doit être postérieure ou égale à la date « Déposé du »."]);
  });
});

describe("fiche", () => {
  it("lit un dossier avec le rôle de l'utilisateur", async () => {
    const body = (await (await get("/api/dossiers/D-0003", INSTRUCTEUR)).json()) as any;
    expect(body.dossier).toMatchObject({ number: "D-0003", status: "EN_INSTRUCTION" });
    expect(body.role).toBe("instructeur");
  });
  it("404 pour un numéro inconnu ou impossible à placer dans un chemin", async () => {
    expect((await get("/api/dossiers/D-9999")).status).toBe(404);
    expect((await get("/api/dossiers/..")).status).toBe(404);
    expect((await get("/api/dossiers/a%2Fb")).status).toBe(404);
    expect((await get("/api/dossiers/")).status).toBe(404);
  });

  it("refuse une saisie invalide, renvoie le dossier relu, n'écrit rien", async () => {
    legacy.requests.length = 0;
    const res = await send("PUT", "/api/dossiers/D-0002", { applicant: " ", subject: "x".repeat(201) });
    expect(res.status).toBe(422);
    const body = (await res.json()) as any;
    expect(body.errors).toEqual(["Le demandeur est obligatoire.", "L'objet doit faire 200 caractères au plus."]);
    expect(body.dossier.status).toBe("BROUILLON");
    expect(legacy.requests.map((r) => r.method)).toEqual(["GET"]);
  });
  it("enregistre un brouillon, accents compris", async () => {
    const res = await send("PUT", "/api/dossiers/D-0005", { applicant: "Gaëlle Le Bihan-Éon", subject: "Cantine « été »" });
    expect(res.status).toBe(200);
    const body = (await (await get("/api/dossiers/D-0005")).json()) as any;
    expect(body.dossier).toMatchObject({ applicant: "Gaëlle Le Bihan-Éon", subject: "Cantine « été »" });
  });
  it("en instruction, seul l'objet change ; remettre le demandeur à l'identique passe", async () => {
    const current = ((await (await get("/api/dossiers/D-0003")).json()) as any).dossier;
    expect((await send("PUT", "/api/dossiers/D-0003", { applicant: current.applicant, subject: "Nouvel objet" })).status).toBe(200);
    const refused = await send("PUT", "/api/dossiers/D-0003", { applicant: "Autre", subject: "Nouvel objet" });
    expect(refused.status).toBe(409);
  });
  it("remis : rien ne change", async () => {
    const current = ((await (await get("/api/dossiers/D-0001")).json()) as any).dossier;
    expect((await send("PUT", "/api/dossiers/D-0001", { applicant: current.applicant, subject: "Autre" })).status).toBe(409);
    expect((await send("PUT", "/api/dossiers/D-0001", { applicant: current.applicant, subject: current.subject })).status).toBe(200);
  });
  it("404 et 400", async () => {
    expect((await send("PUT", "/api/dossiers/D-9999", { applicant: "a", subject: "b" })).status).toBe(404);
    expect((await send("PUT", "/api/dossiers/D-9999", { applicant: "", subject: "b" })).status).toBe(404);
    expect((await send("PUT", "/api/dossiers/D-0002", { applicant: 1, subject: "b" })).status).toBe(400);
    const notJson = await fetch(base + "/api/dossiers/D-0002", {
      method: "PUT",
      headers: { authorization: AGENT, "content-type": "text/plain" },
      body: "{}",
    });
    expect(notJson.status).toBe(415);
  });
  it("refuse une requête inter-sites", async () => {
    const body = { applicant: "a", subject: "b" };
    expect((await send("PUT", "/api/dossiers/D-0002", body, AGENT, { origin: "http://evil.example" })).status).toBe(403);
    expect((await send("PUT", "/api/dossiers/D-0002", body, AGENT, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await send("PUT", "/api/dossiers/D-0002", body, AGENT, { origin: base })).status).toBe(200);
  });
});

describe("remise", () => {
  it("un agent ne remet pas, même par une requête forgée", async () => {
    const res = await send("POST", "/api/dossiers/D-0006/remise", {}, AGENT);
    expect(res.status).toBe(403);
    expect(((await (await get("/api/dossiers/D-0006")).json()) as any).dossier.status).toBe("EN_INSTRUCTION");
  });
  it("un instructeur remet un dossier en instruction, daté par l'horloge de l'application actuelle", async () => {
    const res = await send("POST", "/api/dossiers/D-0006/remise", {}, INSTRUCTEUR);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).dossier).toMatchObject({ status: "REMIS", submittedOn: "2025-11-03" });
  });
  it("refuse (409) un dossier déjà remis ou en brouillon, 404 s'il est inconnu", async () => {
    expect((await send("POST", "/api/dossiers/D-0006/remise", {}, INSTRUCTEUR)).status).toBe(409);
    expect((await send("POST", "/api/dossiers/D-0002/remise", {}, INSTRUCTEUR)).status).toBe(409);
    expect((await send("POST", "/api/dossiers/D-9999/remise", {}, INSTRUCTEUR)).status).toBe(404);
  });
  it("ne remet rien par un GET", async () => {
    expect((await get("/api/dossiers/D-0009/remise", INSTRUCTEUR)).status).toBe(405);
  });
});

describe("accusé de remise", () => {
  it("relaie le document de l'archive sans montrer le jeton", async () => {
    const res = await get("/accuse-de-remise?numero=D-0001");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("Accusé de remise du dossier D-0001");
    expect(archive.requests.at(-1)).toBe(`/accuse-de-remise?jeton=${TOKEN}&numero=D-0001`);
    expect([...res.headers.values()].join("\n")).not.toContain(TOKEN);
  });
  it("exige l'identification", async () => {
    expect((await get("/accuse-de-remise?numero=D-0001", null)).status).toBe(401);
  });
  it("n'existe que pour un dossier remis", async () => {
    const before = archive.requests.length;
    expect((await get("/accuse-de-remise?numero=D-0002")).status).toBe(404);
    expect((await get("/accuse-de-remise?numero=D-9999")).status).toBe(404);
    expect((await get("/accuse-de-remise")).status).toBe(404);
    expect(archive.requests.length).toBe(before);
  });
  it("n'injecte rien dans l'adresse de l'archive", async () => {
    expect((await get("/accuse-de-remise?numero=D-0001%26jeton%3Dx")).status).toBe(404);
  });
});

describe("pannes", () => {
  it("502 si l'application actuelle est injoignable", async () => {
    const dead = await startFakeLegacy();
    const url = dead.url;
    await dead.close();
    const config: Config = {
      port: 0,
      legacyApiUrl: url,
      archiveUrl: archive.url,
      archiveToken: TOKEN,
      users: [{ username: "alice", password: "pw-alice", role: "agent" }],
      clientDir: tmpdir(),
    };
    const app = createApp(config, { log: () => {} });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    const res = await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/dossiers`, { headers: { authorization: AGENT } });
    expect(res.status).toBe(502);
    app.close();
  });
});
