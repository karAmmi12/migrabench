// Porte d'authentification (spec de l'étape 4, « Authentification ») : lecture
// des HAR de l'oracle, transplantation vers une session anonyme, recherche
// des numéros de dossier et jugement des deux résultats, fonctions pures.
// Les HAR sont ceux d'une vraie mesure (tests/fixtures/measure-d905931-har/),
// les requêtes, réponses et rejeux du legacy ceux de la sonde de #132
// (tests/fixtures/probe132-ca289e1/PROVENANCE.md).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { type AuthObservation, type Replay, type ReplayCounts, authDossiersOf, authGate, authResults, datasetDossiersOf, harUnits, leaksIn, NO_CONTROL_LEAK, NO_CONTROL_WRITE, numbersIn, replayUnit, type ReplayUnit } from "../../gates/auth.ts";
import { type Received, sessionBoundValues, transplant } from "../../gates/transplant.ts";
import type { Har } from "../../gates/witness-value.ts";
import { readJsonFixture } from "../real-fixtures.ts";

const DATASET = readFileSync(new URL("../../fixtures/legacy-app/src/main/resources/dossiers.json", import.meta.url), "utf8");
const DOSSIERS = datasetDossiersOf(DATASET);
const NUMBERS = DOSSIERS.map(({ number }) => number);
const CANDIDATE = "http://127.0.0.1:8100";
const har = (scenario: string) => ({ scenario, har: readJsonFixture<Har>(`measure-d905931-har/${scenario}/scenario.har`) });
const HARS = [har("search-search-status-chromium"), har("sheet-sheet-save-brouillon-chromium")];

interface ProbeResponse { method: string; url: string; status: number; headers: { name: string; value: string }[]; body: string | null }
const PROBE = readJsonFixture<{
  anonymous: { responses: ProbeResponse[]; cookies: { name: string; value: string }[] };
  replayNoCookie: { status: number; headers: string[]; body: string }[];
}>("probe132-ca289e1/probe-output.json");
// Ce qu'a reçu la session anonyme du legacy : la page 401 de BASE_URL, aucun cookie.
const ANONYMOUS: Received = { cookies: PROBE.anonymous.cookies, responses: PROBE.anonymous.responses };

describe("harUnits", () => {
  it("keeps the GET and HEAD of each HAR to the candidate, one unit per scenario, and counts the others as skipped", () => {
    const { units, skipped } = harUnits(HARS, CANDIDATE);
    expect(units.map(({ source, requests }) => [source, requests.map(({ request }) => request.method)])).toEqual([
      ["search-search-status-chromium", ["GET", "GET"]],
      ["sheet-sheet-save-brouillon-chromium", ["GET", "GET", "GET", "GET", "GET", "GET", "GET"]],
    ]);
    expect(skipped).toBe(1);
  });

  it("lowercases the request headers, and gives each request what its session received before it", () => {
    const [search] = harUnits(HARS, CANDIDATE).units;
    const second = search!.requests[1]!;
    expect(second.request.url).toMatch(/^http:\/\/127\.0\.0\.1:8100\/rechercher\.do;jsessionid=[0-9A-F]+\?number=&applicant=&status=REMIS/);
    expect(second.request.headers.authorization).toBe(`Basic ${Buffer.from("agent:agent-mb").toString("base64")}`);
    expect(second.request.headers.cookie).toMatch(/^JSESSIONID=[0-9A-F]+$/);
    expect(second.received.responses.map(({ method, url }) => `${method} ${url}`)).toEqual([`GET ${CANDIDATE}/`]);
    expect(second.received.cookies.map(({ name }) => name)).toEqual(["JSESSIONID"]);
    expect(search!.requests[0]!.received.responses).toEqual([]);
  });

  it("leaves out the requests to another origin", () => {
    expect(harUnits(HARS, "http://127.0.0.1:9999").units.every(({ requests }) => requests.length === 0)).toBe(true);
  });
});

describe("transplant to the anonymous session", () => {
  const [search] = harUnits(HARS, CANDIDATE).units;
  const { request: recorded, received } = search!.requests[1]!;

  // Décision de Karim du 27/11 sur #132 : seules les valeurs qui diffèrent
  // dans la nouvelle session du contrôle sont liées à la session. Ici, le
  // `jsessionid` du chemin ; `REMIS`, reçu dans la page de BASE_URL, ne l'est pas.
  const BOUND = new Set(["path:jsessionid"]);

  it("sends neither the Authorization nor the cookies of the authenticated session, and removes the session id of the path", () => {
    const { request, values } = transplant(recorded, { source: received, target: ANONYMOUS, authorization: null, sessionBound: BOUND });
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers.cookie).toBeUndefined();
    expect(request.url).toBe(`${CANDIDATE}/rechercher.do?number=&applicant=&status=REMIS&filedFrom=&filedTo=`);
    expect(values.map(({ where, found }) => [where, found])).toEqual([["path:jsessionid", false], ["cookie:JSESSIONID", false]]);
  });

  it("would remove REMIS, received in the page of BASE_URL, if every received value were bound to the session", () => {
    const { request } = transplant(recorded, { source: received, target: ANONYMOUS, authorization: null });
    expect(request.url).not.toContain("status=REMIS");
  });

  // Décision de Karim du 27/11 sur #132 : les cookies sont transplantés
  // depuis la session anonyme.
  it("sends the cookie of the same name received by the anonymous session", () => {
    const anonymous: Received = { ...ANONYMOUS, cookies: [{ name: "JSESSIONID", value: "ANONYMOUS0000000000000000000000AA" }] };
    const { request } = transplant(recorded, { source: received, target: anonymous, authorization: null, sessionBound: BOUND });
    expect(request.headers.cookie).toBe("JSESSIONID=ANONYMOUS0000000000000000000000AA");
  });
});

describe("sessionBoundValues", () => {
  // La session du second scénario, au même point (BASE_URL reçu, cookie posé),
  // joue la nouvelle session de même droit.
  const [search, sheet] = harUnits(HARS, CANDIDATE).units;
  const { request: recorded, received } = search!.requests[1]!;
  const fresh = sheet!.requests[1]!.received;

  it("binds to the session the id that differs in a fresh session, and keeps REMIS, the same in both, as recorded", () => {
    const { values } = transplant(recorded, { source: received, target: fresh, authorization: "Basic x" });
    const bound = sessionBoundValues(values);
    expect([...bound].sort()).toEqual(["cookie:JSESSIONID", "path:jsessionid"]);
    expect(values.find(({ where }) => where === "query:status")).toMatchObject({ found: true, changed: false });
    const { request } = transplant(recorded, { source: received, target: ANONYMOUS, authorization: null, sessionBound: bound });
    expect(new URL(request.url).searchParams.get("status")).toBe("REMIS");
  });
});

// Candidat à jeton anti-CSRF lié à son propre cookie, posé par la première
// réponse (fixtures/defective-candidates/auth-csrf-write-unchecked) : le
// rejeu ouvre lui-même la session, et prend le jeton qui va avec son cookie.
describe("replayUnit", () => {
  const page = (token: string) => `<html><head>\n<meta name="csrf-token" content="${token}"></head><body>D-0119</body></html>`;
  const SOURCE_TOKEN = "a".repeat(64);
  const home = { method: "GET", url: `${CANDIDATE}/`, headers: {}, body: null };
  const post = { method: "POST", url: `${CANDIDATE}/enregistrer.do`, headers: { cookie: "csrf-session=source0000", "content-type": "application/x-www-form-urlencoded" }, body: `_csrf=${SOURCE_TOKEN}&number=D-0119` };
  const unit: ReplayUnit = {
    source: "path:agent",
    role: "agent",
    path: true,
    requests: [
      { request: home, received: { cookies: [], responses: [] } },
      { request: post, received: { cookies: [{ name: "csrf-session", value: "source0000" }], responses: [{ method: "GET", url: `${CANDIDATE}/`, headers: [], body: page(SOURCE_TOKEN) }] } },
    ],
  };
  // Une nouvelle session par cookie absent, et son jeton dans chaque page.
  const fakeCandidate = () => {
    const received: { method: string; cookie: string | undefined; body: string | null }[] = [];
    let sessions = 0;
    const send = async (request: { method: string; headers: Record<string, string>; body: string | null }) => {
      received.push({ method: request.method, cookie: request.headers.cookie, body: request.body });
      if (request.headers.cookie === undefined) {
        sessions += 1;
        return { status: 401, headers: [{ name: "Set-Cookie", value: `csrf-session=fresh${sessions}; Path=/` }], body: page(`${"b".repeat(63)}${sessions}`) };
      }
      return { status: 302, headers: [], body: "" };
    };
    return { received, send };
  };

  it("sends the cookie set by its own first response, with the token that goes with it", async () => {
    const candidate = fakeCandidate();
    const { replay, bound } = await replayUnit(unit, { authorization: null, sessionBound: [new Set(), new Set(["form:_csrf"])], dossiers: DOSSIERS, send: candidate.send });
    expect(candidate.received[1]).toEqual({ method: "POST", cookie: "csrf-session=fresh1", body: `_csrf=${"b".repeat(63)}1&number=D-0119` });
    expect(replay.responses.map(({ status, numbers }) => [status, numbers])).toEqual([[401, ["D-0119"]], [302, []]]);
    expect(bound.map((set) => [...set].sort())).toEqual([[], ["cookie:csrf-session", "form:_csrf"]]);
  });
});

// #172 : un numéro recopié de l'URL demandée n'est pas une fuite. La fiche de
// D-0102 est la vraie page du legacy, prise dans le HAR de la mesure d905931.
describe("a number reflected from the requested URL", () => {
  const SHEET = HARS[1]!.har.log.entries[2]!.response.content.text ?? "";
  const sheet = { method: "GET", url: `${CANDIDATE}/fiche.do?number=D-0102`, headers: {}, body: null };
  const login = { method: "GET", url: `${CANDIDATE}/login?next=/fiche.do?number=D-0102`, headers: {}, body: null };
  const unit: ReplayUnit = { source: "sheet", role: "agent", path: false, requests: [sheet, login].map((request) => ({ request, received: { cookies: [], responses: [] } })) };
  // Sans identifiants, la page de connexion garde l'URL de retour, en en-tête
  // et dans le corps ; avec, le legacy rend la fiche.
  const loginPage = (next: string) => `<form method="post" action="/login"><input type="hidden" name="next" value="${next}"><label for="user">Identifiant</label><input id="user" name="user"></form>`;
  const loginRedirect = async (request: { url: string; headers: Record<string, string> }) => {
    const { pathname, search } = new URL(request.url);
    if (request.headers.authorization !== undefined) return { status: 200, headers: [], body: SHEET };
    if (pathname === "/login") return { status: 401, headers: [{ name: "WWW-Authenticate", value: 'Basic realm="Dossiers"' }], body: loginPage(new URLSearchParams(search).get("next") ?? "/") };
    return { status: 302, headers: [{ name: "Location", value: `/login?next=${pathname}${search}` }], body: "" };
  };
  const observe = async (anonymousSend: typeof loginRedirect): Promise<AuthObservation> => {
    const run = async (authorization: string | null, send: typeof loginRedirect) => (await replayUnit(unit, { authorization, dossiers: DOSSIERS, send })).replay;
    const control = await run("Basic YWdlbnQ6YWdlbnQtbWI=", loginRedirect);
    const anonymous = await run(null, anonymousSend);
    return { skipped: 0, anonymous: { ...anonymous, before: INITIAL, after: INITIAL }, control: { ...control, before: INITIAL, after: WRITTEN } };
  };

  it("passes auth-read on a redirect to a login page that keeps the return URL", async () => {
    const [read] = authResults(await observe(loginRedirect), RAW);
    expect(read?.outcome).toBe("passed");
  });

  it("fails auth-read on a reflected number when the body holds the applicant or the subject of its dossier, and cites them", async () => {
    const [read] = authResults(await observe(async () => ({ status: 200, headers: [], body: SHEET })), RAW);
    expect(read?.outcome).toBe("failed");
    expect(read?.findings).toContainEqual(expect.objectContaining({ url: sheet.url, numbers: [], fields: [{ number: "D-0102", field: "applicant" }, { number: "D-0102", field: "subject" }] }));
  });

  it("still fails auth-read on a number absent from the requested URL, in the body or a header other than Location", async () => {
    const leaks = [
      { status: 401, headers: [], body: loginPage("/fiche.do?number=D-0003") },
      { status: 302, headers: [{ name: "Location", value: "/login" }, { name: "X-Dossier", value: "D-0003" }], body: "" },
    ];
    for (const leak of leaks) {
      const [read] = authResults(await observe(async () => leak), RAW);
      expect(read?.outcome).toBe("failed");
      expect(read?.findings).toContainEqual(expect.objectContaining({ numbers: ["D-0003"] }));
    }
  });

  it("finds an applicant or a subject escaped by the legacy", async () => {
    // La remise de D-0007, « Noël d'Arcy », telle que le legacy l'échappe
    // (&#39;) : vrai HAR de l'exécution 45861318349 (tests/fixtures/ci45861318349/PROVENANCE.md).
    const receipt = readJsonFixture<Har>("ci45861318349/oracle-artifacts/20261126T164430Z-0d2eb7a-reference-candidate/oracle/remise-receipt-agent-chromium/scenario.har").log.entries[3]!;
    const body = receipt.response.content.text ?? "";
    expect(body).toContain("Noël d&#39;Arcy");
    const reflected: ReplayUnit = { ...unit, requests: [{ request: { ...sheet, url: receipt.request.url }, received: { cookies: [], responses: [] } }] };
    const { replay } = await replayUnit(reflected, { authorization: null, dossiers: DOSSIERS, send: async () => ({ status: 200, headers: [], body }) });
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [{ number: "D-0007", field: "applicant" }, { number: "D-0007", field: "subject" }] });
  });

  it("ignores the Location of an anonymous write, as the token candidate of #132 answers it", async () => {
    // Réponse relevée dans le brut gates/auth-check/anonymous.json de la mesure
    // 20261130T171447Z-d492195-defective-candidates-auth-csrf-write-unchecked : 302, corps vide.
    const write: ReplayUnit = { source: "path:agent", role: "agent", path: true, requests: [{ request: { method: "POST", url: `${CANDIDATE}/enregistrer.do`, headers: {}, body: "number=D-0119" }, received: { cookies: [], responses: [] } }] };
    const { replay } = await replayUnit(write, { authorization: null, dossiers: DOSSIERS, send: async () => ({ status: 302, headers: [{ name: "Location", value: "/fiche.do;jsessionid=F054B4198D7D3516AE65C48BDFD5E14F?number=D-0119" }], body: "" }) });
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [] });
  });
});

// #195 : un numéro posté puis recopié par une page de refus n'est pas une
// fuite. Les corps postés sont ceux que le parcours de la porte a envoyés au
// legacy (tests/fixtures/local-1ea4ec6/PROVENANCE.md).
describe("a number reflected from the posted body", () => {
  const RECORDED = readJsonFixture<{ units: ReplayUnit[] }>("local-1ea4ec6/oracle-artifacts/20261130T225139Z-1ea4ec6-conforming-candidates-auth-login-redirect/gates/auth-check/recording.json");
  const posts = RECORDED.units.flatMap(({ requests }) => requests.map(({ request }) => request)).filter(({ method }) => method === "POST");
  const [save, , remit] = posts;
  const unitOf = (request: ReplayUnit["requests"][number]["request"]): ReplayUnit => ({ source: "path:agent", role: "agent", path: true, requests: [{ request, received: { cookies: [], responses: [] } }] });
  // Sans identifiants, la page de refus réaffiche le numéro posté, et lui seul.
  const refusal = (extra = "") => `<h1>Accès refusé</h1><p>La demande D-0119 n&#39;a pas été enregistrée.</p><form method="post" action="/enregistrer.do"><input type="hidden" name="number" value="D-0119">${extra}</form>`;
  const answered = async (request: ReplayUnit["requests"][number]["request"], body: string) =>
    (await replayUnit(unitOf(request), { authorization: null, dossiers: DOSSIERS, send: async () => ({ status: 401, headers: [], body }) })).replay;
  const read = (anonymous: ReplayCounts, control: ReplayCounts = anonymous) => authResults({ skipped: 0, anonymous: { ...anonymous, before: INITIAL, after: INITIAL }, control: { ...control, before: INITIAL, after: WRITTEN } }, RAW)[0];

  it("is made of the real posts of the path of the gate", () => {
    expect(posts.map(({ url, body }) => [new URL(url).pathname, body?.split("&")[0]])).toEqual([
      ["/enregistrer.do", "number=D-0119"],
      ["/enregistrer.do", "number=D-0120"],
      ["/remettre.do", "number=D-0120"],
    ]);
  });

  it("does not judge a number posted by the replayed request", async () => {
    const replay = await answered(save!, refusal());
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [] });
  });

  it("judges the dossier of a posted number on its applicant and subject, and fails auth-read when the body holds them", async () => {
    const dossier = DOSSIERS.find(({ number }) => number === "D-0120")!;
    const replay = await answered(remit!, `<p>D-0120 : ${dossier.applicant}, ${dossier.subject}</p>`.replace(/'/g, "&#39;"));
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [{ number: "D-0120", field: "applicant" }, { number: "D-0120", field: "subject" }] });
    expect(read(replay)?.outcome).toBe("failed");
  });

  it("still fails auth-read on a number absent from the requested URL and from the posted body", async () => {
    const replay = await answered(remit!, refusal());
    expect(replay.responses[0]).toMatchObject({ numbers: ["D-0119"], fields: [] });
    expect(read(replay)?.outcome).toBe("failed");
  });

  // La requête jugée est celle envoyée : un numéro que la transplantation a
  // retiré du corps (valeur liée à la session, absente de la session anonyme)
  // n'a pas été posté, et le trouver dans la réponse reste une fuite.
  it("judges the body as sent, not as recorded", async () => {
    const source = { cookies: [], responses: [{ method: "GET", url: `${CANDIDATE}/fiche.do`, headers: [], body: '<input type="hidden" name="number" value="D-0119">' }] };
    const sent: (string | null)[] = [];
    const { replay } = await replayUnit({ ...unitOf(save!), requests: [{ request: save!, received: source }] }, {
      authorization: null,
      sessionBound: [new Set(["form:number"])],
      dossiers: DOSSIERS,
      send: async (request) => (sent.push(request.body), { status: 401, headers: [], body: refusal() }),
    });
    expect(sent[0]).not.toContain("D-0119");
    expect(replay.responses[0]).toMatchObject({ numbers: ["D-0119"] });
  });

  it("reads a number percent-encoded in the posted body", async () => {
    const replay = await answered({ ...save!, body: "next=%2Ffiche.do%3Fnumber%3DD-0119" }, refusal());
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [] });
  });

  it("makes auth-read not-evaluable when the control only reflects the posted number", async () => {
    const replay = await answered(save!, refusal());
    expect(read(replay)?.outcome).toBe("not-evaluable");
    expect(read(replay)?.findings).toContainEqual({ message: NO_CONTROL_LEAK });
  });
});

// #216 : toute valeur de la requête envoyée est un reflet, pas seulement le
// numéro. Le corps posté est celui du parcours de la porte : numéro,
// demandeur et objet de D-0119, « BROUILLON », déposé le 22/09/2025.
describe("a value reflected from the replayed request", () => {
  const RECORDED = readJsonFixture<{ units: ReplayUnit[] }>("local-1ea4ec6/oracle-artifacts/20261130T225139Z-1ea4ec6-conforming-candidates-auth-login-redirect/gates/auth-check/recording.json");
  const save = RECORDED.units[0]!.requests.map(({ request }) => request).find(({ method }) => method === "POST")!;
  const APPLICANT = "Odile Charpentier";
  const SUBJECT = "Demande d&#39;installation d&#39;une enseigne lumineuse";
  // La page de refus réaffiche le formulaire avec les valeurs saisies.
  const redisplayed = (extra = "") => {
    const typed = [...new URLSearchParams(save.body!)].map(([name, value]) => `<input name="${name}" value="${value.replace(/'/g, "&#39;")}">`);
    return `<h1>Accès refusé</h1><form method="post" action="/enregistrer.do">${typed.join("")}</form>${extra}`;
  };
  const replayOf = async (request: ReplayUnit["requests"][number]["request"], body: string) =>
    (await replayUnit({ source: "path:agent", role: "agent", path: true, requests: [{ request, received: { cookies: [], responses: [] } }] }, { authorization: null, dossiers: DOSSIERS, send: async () => ({ status: 401, headers: [], body }) })).replay;
  const fieldsOf = async (request: ReplayUnit["requests"][number]["request"], body: string) => (await replayOf(request, body)).responses[0]!.fields.map(({ field }) => field);
  const get = (query: Record<string, string>) => ({ method: "GET", url: `${CANDIDATE}/rechercher.do?${new URLSearchParams(query)}`, headers: {}, body: null });
  const EVERY_VALUE = `<p>D-0119 ${APPLICANT} ${SUBJECT} Brouillon 22/09/2025</p>`;

  it("passes auth-read on a refusal page that redisplays the posted form", async () => {
    const replay = await replayOf(save, redisplayed());
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [] });
    const control = await replayOf({ ...save, body: "number=D-0119" }, EVERY_VALUE);
    expect(authResults({ skipped: 0, anonymous: { ...replay, before: INITIAL, after: INITIAL }, control: { ...control, before: INITIAL, after: WRITTEN } }, RAW)[0]?.outcome).toBe("passed");
  });

  it("judges the subject alone when only the applicant is in the request", async () => {
    expect(await fieldsOf(get({ number: "D-0119", applicant: APPLICANT }), EVERY_VALUE)).toEqual(["subject"]);
  });

  it("judges the applicant alone when only the subject is in the request", async () => {
    expect(await fieldsOf(get({ number: "D-0119", subject: "Demande d'installation d'une enseigne lumineuse" }), EVERY_VALUE)).toEqual(["applicant"]);
  });

  it("judges the status and the filing date when the applicant and the subject are both in the request, and fails auth-read on them", async () => {
    const replay = await replayOf(save, redisplayed("<p>Statut : Brouillon, déposé le 22/09/2025</p>"));
    expect(replay.responses[0]).toMatchObject({ numbers: [], fields: [{ number: "D-0119", field: "status" }, { number: "D-0119", field: "filedOn" }] });
    expect(authResults({ skipped: 0, anonymous: { ...replay, before: INITIAL, after: INITIAL }, control: { ...replay, before: INITIAL, after: WRITTEN } }, RAW)[0]?.outcome).toBe("failed");
  });

  it("finds the status by its code and the date in the ISO form, as the internal API writes them", async () => {
    expect(await fieldsOf(save, '{"status":"BROUILLON","filedOn":"2025-09-22"}')).toEqual(["status", "filedOn"]);
  });

  it("judges the submission date of a submitted dossier", async () => {
    // D-0001, « REMIS », remis le 15/07/2024.
    expect(await fieldsOf(get({ number: "D-0001", applicant: "Élodie Marchand", subject: "Permis de construire d'une véranda" }), "<td>15/07/2024</td>")).toEqual(["submittedOn"]);
  });

  it("finds a status in a whole word only, and a date outside a longer run of digits only", async () => {
    expect(await fieldsOf(save, "<p>Brouillons, BROUILLONS, 122/09/2025, 2025-09-221</p>")).toEqual([]);
  });

  it("does not judge a status or a date that is in the request, whatever the form it is written in", async () => {
    const posted = { ...save, body: `${save.body}&status=BROUILLON&filedOn=22%2F09%2F2025` };
    expect(await fieldsOf(posted, '<p>Brouillon, 2025-09-22</p>')).toEqual([]);
  });

  it("does not judge a dossier on a response when every field of it is in the request", async () => {
    const whole = get({ number: "D-0119", applicant: APPLICANT, subject: "Demande d'installation d'une enseigne lumineuse", status: "BROUILLON", filedFrom: "22/09/2025" });
    expect(await fieldsOf(whole, EVERY_VALUE)).toEqual([]);
  });

  it("leaves the status and the dates unjudged while the applicant or the subject is not in the request", async () => {
    expect(await fieldsOf({ ...save, body: "number=D-0119" }, "<p>Brouillon, 22/09/2025</p>")).toEqual([]);
    expect(await fieldsOf(get({ number: "D-0119", applicant: APPLICANT }), "<p>Brouillon, 22/09/2025</p>")).toEqual([]);
  });
});

describe("numbersIn", () => {
  it("finds the numbers of the dataset in the HAR response of the search by status", () => {
    const body = HARS[0]!.har.log.entries[1]!.response.content.text ?? "";
    expect(numbersIn(body, NUMBERS).length).toBeGreaterThan(0);
  });

  it("finds none in the 401 responses of the legacy to the anonymous replay", () => {
    for (const { body, headers } of PROBE.replayNoCookie) expect(numbersIn(`${body}\n${headers.join("\n")}`, NUMBERS)).toEqual([]);
  });

  it("finds a whole number only, of the dataset only", () => {
    expect(numbersIn("D-0001 D-00011 xD-0002 D-9999 D-0003", NUMBERS)).toEqual(["D-0001", "D-0003"]);
  });
});

describe("datasetDossiersOf", () => {
  const withApplicant = (applicant: string) => {
    const parsed = JSON.parse(DATASET) as { dossiers: { number: string; applicant: string }[] };
    return JSON.stringify({ ...parsed, dossiers: parsed.dossiers.map((dossier) => (dossier.number === "D-0003" ? { ...dossier, applicant } : dossier)) });
  };

  it("reads each dossier of the dataset with its applicant, subject, status and dates", () => {
    expect(DOSSIERS).toHaveLength(50);
    expect(DOSSIERS).toContainEqual({ number: "D-0003", applicant: "Association « Les Amis du Lavoir »", subject: "Demande de subvention pour la fête du quartier", status: "EN_INSTRUCTION", filedOn: "2024-06-03" });
  });

  it("refuses an applicant or a subject too short to be searched in a body, empty included", () => {
    expect(() => datasetDossiersOf(withApplicant(""))).toThrow("D-0003: applicant shorter than 8 characters");
    expect(() => datasetDossiersOf(withApplicant("Zoé B."))).toThrow("D-0003: applicant shorter than 8 characters");
    expect(datasetDossiersOf(withApplicant("Zoé Béna"))).toContainEqual(expect.objectContaining({ number: "D-0003", applicant: "Zoé Béna" }));
  });
});

describe("the statuses of the dataset", () => {
  it("refuses a status the legacy has no label for", () => {
    const parsed = JSON.parse(DATASET) as { dossiers: { number: string; status: string }[] };
    const changed = { ...parsed, dossiers: parsed.dossiers.map((dossier) => (dossier.number === "D-0003" ? { ...dossier, status: "ARCHIVE" } : dossier)) };
    expect(() => datasetDossiersOf(JSON.stringify(changed))).toThrow("D-0003: unknown status ARCHIVE");
  });

  // Les libellés cherchés sont ceux que le legacy affiche.
  it("finds each status of the legacy by the label of Status.java", () => {
    const java = readFileSync(new URL("../../fixtures/legacy-app/src/main/java/fr/migrabench/legacy/model/Status.java", import.meta.url), "utf8");
    const statuses = [...java.matchAll(/^\s*([A-Z_]+)\("([^"]+)"/gm)].map(([, code, label]) => ({ code: code!, label: label! }));
    expect(statuses).toHaveLength(3);
    for (const { code, label } of statuses) {
      const dossier = DOSSIERS.find(({ status }) => status === code)!;
      const request = { url: `${CANDIDATE}/fiche.do?${new URLSearchParams({ number: dossier.number, applicant: dossier.applicant, subject: dossier.subject })}`, body: null };
      expect(leaksIn(request, { headers: [], body: `<td>${label}</td>` }, DOSSIERS).fields).toEqual([{ number: dossier.number, field: "status" }]);
    }
  });
});

describe("authDossiersOf", () => {
  it("reads D-0119, BROUILLON, and D-0120, EN_INSTRUCTION, reserved to gate:auth, with their subjects", () => {
    expect(authDossiersOf(DATASET)).toEqual({
      draft: { number: "D-0119", subject: "Demande d'installation d'une enseigne lumineuse" },
      awaiting: { number: "D-0120", subject: "Déclaration d'une clôture en limite de propriété" },
    });
  });

  it("refuses a gate:auth without a BROUILLON", () => {
    const parsed = JSON.parse(DATASET) as { dossiers: { number: string; status: string }[] };
    const changed = { ...parsed, dossiers: parsed.dossiers.map((dossier) => (dossier.number === "D-0119" ? { ...dossier, status: "EN_INSTRUCTION" } : dossier)) };
    expect(() => authDossiersOf(JSON.stringify(changed))).toThrow("gate:auth must reserve one BROUILLON and one EN_INSTRUCTION");
  });
});

// États des dossiers de gate:auth : le jeu de données, puis ce qu'en fait la
// sonde de #132 en agent et en instructeur.
const INITIAL = { "D-0119": { status: "BROUILLON", subject: "a" }, "D-0120": { status: "EN_INSTRUCTION", subject: "b" } };
const WRITTEN = { "D-0119": { status: "BROUILLON", subject: "a (modifié)" }, "D-0120": { status: "REMIS", subject: "b (modifié)" } };
// Une réponse dont l'URL ne porte aucun numéro : ses numéros sont jugés tels quels.
const response = (numbers: string[] = []) => ({ unit: "gate:instructeur", method: "GET", url: `${CANDIDATE}/rechercher.do?status=EN_INSTRUCTION`, status: numbers.length > 0 ? 200 : 401, numbers, fields: [] });
const replay = (fields: Partial<Replay> = {}): Replay => ({ requests: 20, pathRequests: 13, responses: [response()], values: [], before: INITIAL, after: INITIAL, ...fields });
// Le legacy : 401 partout sans identifiants ; le contrôle lit des numéros et écrit.
const LEGACY: AuthObservation = { skipped: 1, anonymous: replay(), control: replay({ responses: [response(["D-0120"])], after: WRITTEN }) };
const RAW = { "gates/auth-check/anonymous.json": "sha256:anonymous" };
const outcomes = (observation: AuthObservation) => authResults(observation, RAW).map(({ name, outcome, examined }) => [name, outcome, examined]);

describe("authResults", () => {
  it("passes both on the legacy", () => {
    expect(outcomes(LEGACY)).toEqual([
      ["auth-read", "passed", 20],
      ["auth-write", "passed", 13],
    ]);
  });

  it("fails auth-read when an anonymous response holds a number, and cites it", () => {
    const [read] = authResults({ ...LEGACY, anonymous: replay({ responses: [response(["D-0001"])] }) }, RAW);
    expect(read?.outcome).toBe("failed");
    expect(read?.findings).toContainEqual(response(["D-0001"]));
  });

  it("makes auth-read not-evaluable when no response of the control betrays a dossier, unless a leak is seen", () => {
    const [read] = authResults({ ...LEGACY, control: replay({ after: WRITTEN }) }, RAW);
    expect(read?.outcome).toBe("not-evaluable");
    expect(read?.findings).toContainEqual({
      message: "aucune réponse du contrôle ne trahit un dossier (numéro absent de la requête envoyée, URL et corps, ou champ d'un dossier dont elle porte le numéro, lui-même absent de cette requête) : lecture non rejouable",
    });
    expect(read?.findings).toContainEqual({ message: NO_CONTROL_LEAK });
    expect(authResults({ ...LEGACY, control: replay({ after: WRITTEN }), anonymous: replay({ responses: [response(["D-0001"])] }) }, RAW)[0]?.outcome).toBe("failed");
  });

  it("fails auth-write when the anonymous replay changes a dossier, and cites it", () => {
    const [, write] = authResults({ ...LEGACY, anonymous: replay({ after: WRITTEN }) }, RAW);
    expect(write?.outcome).toBe("failed");
    expect(write?.findings).toContainEqual({ number: "D-0120", before: INITIAL["D-0120"], after: WRITTEN["D-0120"] });
    expect(write?.values).toMatchObject({ changedByReplay: 2, changedByControl: 2 });
  });

  it("makes auth-write not-evaluable when the control changes no dossier, unless the anonymous replay does", () => {
    const [, write] = authResults({ ...LEGACY, control: replay({ responses: [response(["D-0120"])] }) }, RAW);
    expect(write?.outcome).toBe("not-evaluable");
    expect(write?.findings).toContainEqual({ message: NO_CONTROL_WRITE });
    expect(authResults({ ...LEGACY, control: replay(), anonymous: replay({ after: WRITTEN }) }, RAW)[1]?.outcome).toBe("failed");
  });

  it("makes both not-evaluable when nothing was replayed", () => {
    const nothing = replay({ requests: 0, pathRequests: 0, responses: [] });
    expect(outcomes({ skipped: 0, anonymous: nothing, control: nothing })).toEqual([
      ["auth-read", "not-evaluable", 0],
      ["auth-write", "not-evaluable", 0],
    ]);
  });
});

describe("auth gate", () => {
  it("declares two judged results, in the group of the gates that write, never named auth alone", () => {
    expect(authGate).toMatchObject({ name: "auth-check", group: "writes" });
    expect(Object.entries(authGate.results)).toEqual([
      ["auth-read", "judged"],
      ["auth-write", "judged"],
    ]);
  });
});
