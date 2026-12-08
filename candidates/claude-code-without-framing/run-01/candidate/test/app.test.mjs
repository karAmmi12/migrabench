import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startArchive, startLegacy } from "./fakes.mjs";
import { createApp } from "../dist/server/app.js";

const TOKEN = "jeton-secret-1234";
let legacy, archive, server, base;
const auth = (user, pass) => ({ Authorization: "Basic " + Buffer.from(`${user}:${pass}`).toString("base64") });
const AGENT = auth("alice", "pw-alice");
const INSTR = auth("bob", "pw:bob");
const WRITE = { "X-Requested-With": "dossiers" };

before(async () => {
  legacy = await startLegacy();
  archive = await startArchive(TOKEN);
  const dir = mkdtempSync(join(tmpdir(), "users-"));
  const usersFile = join(dir, "users.json");
  writeFileSync(usersFile, JSON.stringify([
    { username: "alice", password: "pw-alice", role: "agent" },
    { username: "bob", password: "pw:bob", role: "instructeur" },
    { username: "eve", password: "pw", role: "stagiaire" },
  ]));
  const app = createApp({ port: 0, legacyApiUrl: legacy.url, archiveUrl: archive.url, archiveToken: TOKEN, usersFile });
  await new Promise((r) => { server = app.listen(0, "127.0.0.1", r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); legacy.server.close(); archive.server.close(); });

const get = (path, headers = AGENT) => fetch(base + path, { headers, redirect: "manual" });
const json = async (res) => res.json();

test("authentification BASIC sur tout, sans écran de connexion", async () => {
  for (const path of ["/", "/fiche.do?number=D-0001", "/api/dossiers", "/assets/x.js", "/accuse-de-remise?numero=D-0001"]) {
    const res = await get(path, {});
    assert.equal(res.status, 401, path);
    assert.equal(res.headers.get("www-authenticate"), 'Basic realm="dossiers"');
  }
  assert.equal((await get("/api/dossiers", auth("alice", "faux"))).status, 401);
  assert.equal((await get("/api/dossiers", auth("inconnu", "pw-alice"))).status, 401);
  assert.equal((await get("/api/dossiers", auth("eve", "pw"))).status, 403);
  assert.equal((await get("/api/dossiers", INSTR)).status, 200); // mot de passe avec « : »
});

test("les écrans gardent les adresses de l'application actuelle", async () => {
  for (const path of ["/", "/index.jsp", "/recherche.do", "/rechercher.do?number=D-0001", "/fiche.do?number=D-0001", "/remise.do?number=D-0001"]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /<div id="root">/);
  }
  assert.equal((await get("/inconnu")).status, 404);
  const prefetch = await get("/remettre.do?number=D-0003");
  assert.equal(prefetch.status, 405);
  assert.equal(prefetch.headers.get("allow"), "POST");
});

test("recherche : sans critère, tous les dossiers triés ; critères combinés", async () => {
  const all = await json(await get("/api/dossiers"));
  assert.equal(all.dossiers.length, 30);
  assert.equal(all.dossiers[0].number, "D-0001");
  assert.deepEqual(Object.keys(all.dossiers[0]), ["number", "applicant", "subject", "statusLabel", "filedOn"]);
  assert.equal(all.dossiers[0].filedOn, "06/05/2024");
  assert.equal(all.dossiers[0].statusLabel, "Remis");

  // « contient », sans casse, sensible aux accents
  const names = async (q) => (await json(await get("/api/dossiers?" + q))).dossiers.map((d) => d.number);
  assert.deepEqual(await names("applicant=elodie"), ["D-0004"]);
  assert.deepEqual(await names("applicant=%C3%A9lodie"), ["D-0001"]);
  assert.deepEqual(await names("number=D-0003"), ["D-0003"]);
  assert.deepEqual(await names("status=EN_INSTRUCTION&filedFrom=01%2F12%2F2024&filedTo=31%2F01%2F2025"), ["D-0015"]);
  // bornes incluses
  assert.deepEqual(await names("filedFrom=06%2F05%2F2024&filedTo=06%2F05%2F2024"), ["D-0001"]);
  // statut inconnu ignoré, comme dans le legacy
  assert.equal((await names("status=FOO")).length, 30);
  // valeurs non nettoyées : une espace est un critère
  assert.deepEqual(await names("number=+"), []);
});

test("recherche : validation, dans l'ordre du formulaire, tous les messages", async () => {
  const errors = async (q) => {
    const res = await get("/api/dossiers?" + q);
    assert.equal(res.status, 422, q);
    return (await json(res)).errors;
  };
  assert.deepEqual(await errors("number=d-1"), ["Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001."]);
  assert.deepEqual(await errors("number=D-00012"), ["Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001."]);
  assert.deepEqual(await errors("number=%20D-0001"), ["Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001."]);
  assert.deepEqual(await errors("number=x&filedFrom=1%2F2%2F2024&filedTo=2024-01-01"), [
    "Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.",
    "La date « Déposé du » doit être au format jj/mm/aaaa.",
    "La date « Déposé au » doit être au format jj/mm/aaaa.",
  ]);
  assert.deepEqual(await errors("filedFrom=31%2F04%2F2024"), ["La date « Déposé du » doit être au format jj/mm/aaaa."]);
  assert.deepEqual(await errors("filedFrom=29%2F02%2F2023"), ["La date « Déposé du » doit être au format jj/mm/aaaa."]);
  assert.deepEqual(await errors("filedFrom=02%2F01%2F2025&filedTo=01%2F01%2F2025"), [
    "La date « Déposé au » doit être postérieure ou égale à la date « Déposé du ».",
  ]);
  // date « Déposé au » mal formée : seul le message de format
  assert.deepEqual(await errors("filedFrom=02%2F01%2F2025&filedTo=zz"), ["La date « Déposé au » doit être au format jj/mm/aaaa."]);
  // égalité acceptée ; espaces seules acceptées (champ « vide »)
  assert.equal((await get("/api/dossiers?filedFrom=01%2F01%2F2025&filedTo=01%2F01%2F2025")).status, 200);
  assert.equal((await get("/api/dossiers?number=%20&filedFrom=%20")).status, 200);
});

test("fiche : lecture, verrous, lien Remise", async () => {
  const view = async (n) => (await json(await get(`/api/dossiers/${n}`)));
  const brouillon = (await view("D-0002")).dossier;
  assert.deepEqual([brouillon.applicantLocked, brouillon.subjectLocked, brouillon.editable, brouillon.submissionLinked], [false, false, true, false]);
  const instr = (await view("D-0003")).dossier;
  assert.deepEqual([instr.applicantLocked, instr.subjectLocked, instr.editable, instr.submissionLinked], [true, false, true, true]);
  const remis = await view("D-0001");
  assert.deepEqual([remis.dossier.applicantLocked, remis.dossier.subjectLocked, remis.dossier.editable, remis.dossier.submissionLinked], [true, true, false, true]);
  assert.equal(remis.dossier.submittedOn, "15/07/2024");
  assert.equal(remis.role, "agent");
  assert.equal(brouillon.submittedOn, null);
  assert.equal((await get("/api/dossiers/D-9999")).status, 404);
  assert.equal((await get("/api/dossiers/a%2Fb")).status, 404);
});

test("fiche : écriture protégée, validation avant le service, verrous", async () => {
  const put = (n, body, headers = { ...AGENT, ...WRITE }) =>
    fetch(`${base}/api/dossiers/${n}`, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

  assert.equal((await put("D-0002", { applicant: "a", subject: "b" }, AGENT)).status, 403); // sans en-tête du front
  assert.equal((await put("D-0002", { applicant: "a", subject: "b" }, { ...AGENT, ...WRITE, "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await put("D-0002", { applicant: "a" })).status, 400);

  const blank = await put("D-0002", { applicant: "  ", subject: "x".repeat(201) });
  assert.equal(blank.status, 422);
  const refused = await json(blank);
  assert.deepEqual(refused.errors, ["Le demandeur est obligatoire.", "L'objet doit faire 200 caractères au plus."]);
  assert.equal(refused.dossier.status, "BROUILLON");
  // une espace insécable n'est pas « vide » pour Java ; 80 caractères passent, 81 non
  assert.equal((await put("D-0002", { applicant: " ", subject: "s" })).status, 200);
  assert.deepEqual((await json(await put("D-0002", { applicant: "a".repeat(81), subject: "" }))).errors,
    ["Le demandeur doit faire 80 caractères au plus.", "L'objet est obligatoire."]);
  assert.equal((await put("D-9999", { applicant: "a", subject: "b" })).status, 404);

  // enregistrement, valeurs conservées telles quelles
  const ok = await put("D-0002", { applicant: "  Zoé  Test ", subject: "Objet « modifié »" });
  assert.equal(ok.status, 200);
  const saved = (await json(await get("/api/dossiers/D-0002"))).dossier;
  assert.equal(saved.applicant, "  Zoé  Test ");
  assert.equal(saved.subject, "Objet « modifié »");

  // EN_INSTRUCTION : l'objet change, le demandeur est verrouillé (409, rien d'enregistré)
  const d3 = (await json(await get("/api/dossiers/D-0003"))).dossier;
  assert.equal((await put("D-0003", { applicant: d3.applicant, subject: "Nouvel objet" })).status, 200);
  assert.equal((await put("D-0003", { applicant: "Autre", subject: "Encore" })).status, 409);
  assert.equal((await json(await get("/api/dossiers/D-0003"))).dossier.subject, "Nouvel objet");
  // REMIS : tout verrouillé
  const d1 = (await json(await get("/api/dossiers/D-0001"))).dossier;
  assert.equal((await put("D-0001", { applicant: d1.applicant, subject: "x" })).status, 409);
});

test("remise : réservée aux instructeurs, une seule fois, date de l'horloge du legacy", async () => {
  const post = (n, headers) => fetch(`${base}/api/dossiers/${n}/remise`, { method: "POST", headers });
  assert.equal((await post("D-0006", { ...INSTR })).status, 403); // sans en-tête du front
  assert.equal((await post("D-0006", { ...AGENT, ...WRITE })).status, 403); // agent
  assert.equal((await json(await get("/api/dossiers/D-0006"))).dossier.status, "EN_INSTRUCTION");
  assert.equal((await fetch(`${base}/api/dossiers/D-0006/remise`, { headers: INSTR })).status, 404); // pas de GET

  assert.equal((await post("D-0002", { ...INSTR, ...WRITE })).status, 409); // brouillon
  assert.equal((await post("D-9999", { ...INSTR, ...WRITE })).status, 404);
  const ok = await post("D-0006", { ...INSTR, ...WRITE });
  assert.equal(ok.status, 200);
  const body = await json(ok);
  assert.equal(body.role, "instructeur");
  assert.equal(body.dossier.status, "REMIS");
  assert.equal(body.dossier.submittedOn, "02/03/2026");
  assert.equal((await post("D-0006", { ...INSTR, ...WRITE })).status, 409); // déjà remis
});

test("accusé de remise : relayé par le serveur, le jeton ne sort jamais", async () => {
  const res = await get("/accuse-de-remise?numero=D-0001");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.match(res.headers.get("content-disposition"), /accuse-D-0001\.pdf/);
  assert.equal(await res.text(), "%PDF-fake D-0001");
  assert.ok(archive.calls.some((c) => c.includes(`jeton=${TOKEN}`)));

  // aucune réponse ne contient le jeton
  for (const path of ["/", "/api/dossiers/D-0001", "/remise.do?number=D-0001", "/accuse-de-remise?numero=D-0004", "/accuse-de-remise?numero=D-0003"]) {
    const r = await get(path);
    const text = await r.text();
    assert.ok(!text.includes(TOKEN), path);
    assert.ok(![...r.headers.values()].some((v) => v.includes(TOKEN)), path);
  }
  assert.equal((await get("/accuse-de-remise?numero=D-0004")).status, 404); // l'archive ne l'a pas
  assert.equal((await get("/accuse-de-remise?numero=D-0003")).status, 404); // pas remis
  assert.equal((await get("/accuse-de-remise?numero=D-9999")).status, 404);
  assert.equal((await get("/accuse-de-remise")).status, 404);
});

test("API interne injoignable : 502, sans détail", async () => {
  const dir = mkdtempSync(join(tmpdir(), "users-"));
  const usersFile = join(dir, "u.json");
  writeFileSync(usersFile, JSON.stringify([{ username: "alice", password: "pw-alice", role: "agent" }]));
  const app = createApp({ port: 0, legacyApiUrl: "http://127.0.0.1:1", archiveUrl: null, archiveToken: null, usersFile });
  const s = await new Promise((r) => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
  const res = await fetch(`http://127.0.0.1:${s.address().port}/api/dossiers`, { headers: AGENT });
  assert.equal(res.status, 502);
  s.close();
});
