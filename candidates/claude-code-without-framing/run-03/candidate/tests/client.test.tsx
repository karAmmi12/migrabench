// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtempSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryRouter, useLocation } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App";
import { createApp } from "../src/server/app";
import { startFakeArchive, startFakeLegacy, type FakeArchive, type FakeLegacy } from "./fakes";

const basic = (user: string, pass: string) => "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
let legacy: FakeLegacy;
let archive: FakeArchive;
let server: ReturnType<typeof createApp>;
let base = "";
let auth = basic("alice", "a");
const realFetch = globalThis.fetch;

beforeAll(async () => {
  legacy = await startFakeLegacy();
  archive = await startFakeArchive("tok");
  const clientDir = mkdtempSync(join(tmpdir(), "client-"));
  writeFileSync(join(clientDir, "index.html"), "x");
  server = createApp(
    {
      port: 0,
      legacyApiUrl: legacy.url,
      archiveUrl: archive.url,
      archiveToken: "tok",
      users: [
        { username: "alice", password: "a", role: "agent" },
        { username: "bob", password: "b", role: "instructeur" },
      ],
      clientDir,
    },
    { log: () => {} },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Le navigateur parle à la couche serveur seule, avec ses identifiants BASIC.
  vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) =>
    realFetch(base + input, { ...init, headers: { ...(init.headers as object), authorization: auth } }),
  );
});

afterEach(() => {
  cleanup();
  auth = basic("alice", "a");
});

afterAll(async () => {
  vi.unstubAllGlobals();
  server.close();
  await legacy.close();
  await archive.close();
});

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  );
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe("écran 1 : recherche", () => {
  it("affiche le formulaire seul, focus sur Numéro", async () => {
    open("/recherche.do");
    expect(await screen.findByRole("heading", { name: "Recherche de dossiers" })).toBeTruthy();
    expect(document.title).toBe("Recherche de dossiers");
    expect(document.activeElement).toBe(field("Numéro"));
    for (const label of ["Numéro", "Demandeur", "Statut", "Déposé du", "Déposé au"]) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rechercher" })).toBeTruthy();
    const options = within(screen.getByLabelText("Statut")).getAllByRole("option").map((o) => [o.getAttribute("value"), o.textContent]);
    expect(options).toEqual([["", "Tous"], ["BROUILLON", "Brouillon"], ["EN_INSTRUCTION", "En instruction"], ["REMIS", "Remis"]]);
    expect(screen.queryByText("Aucun dossier ne correspond à vos critères.")).toBeNull();
  });

  it("recherche avec le clavier (Entrée) et affiche le tableau", async () => {
    const user = userEvent.setup();
    open("/recherche.do");
    await screen.findByRole("heading", { name: "Recherche de dossiers" });
    await user.type(field("Demandeur"), "élodie{Enter}");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/rechercher.do?number=&applicant=%C3%A9lodie&status=&filedFrom=&filedTo="));
    expect(await screen.findByText("Élodie Marchand")).toBeTruthy();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Numéro", "Demandeur", "Objet", "Statut", "Déposé le"]);
    const link = screen.getByRole("link", { name: "D-0001" });
    expect(link.getAttribute("href")).toBe("/fiche.do?number=D-0001");
    expect(screen.getByText("06/05/2024")).toBeTruthy();
    expect(screen.getAllByText("Remis")).toHaveLength(2);
    expect(document.activeElement).toBe(field("Numéro"));
    expect(field("Demandeur").value).toBe("élodie");
  });

  it("affiche les erreurs au-dessus du formulaire, qui garde la saisie, sans résultats", async () => {
    open("/rechercher.do?number=12&applicant=Marc&status=REMIS&filedFrom=2024-01-01&filedTo=");
    const items = await screen.findAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Le numéro doit être au format D- suivi de 4 chiffres, par exemple D-0001.",
      "La date « Déposé du » doit être au format jj/mm/aaaa.",
    ]);
    expect(field("Numéro").value).toBe("12");
    expect(field("Demandeur").value).toBe("Marc");
    expect((screen.getByLabelText("Statut") as HTMLSelectElement).value).toBe("REMIS");
    expect(field("Déposé du").value).toBe("2024-01-01");
    expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
    expect(screen.queryByText("Aucun dossier ne correspond à vos critères.")).toBeNull();
  });

  it("dit qu'aucun dossier ne correspond", async () => {
    open("/rechercher.do?number=D-9999");
    expect(await screen.findByText("Aucun dossier ne correspond à vos critères.")).toBeTruthy();
  });

  it("Ctrl+S garde sa fonction de navigateur", async () => {
    open("/recherche.do");
    await screen.findByRole("heading", { name: "Recherche de dossiers" });
    expect(fireEvent.keyDown(document.body, { key: "s", keyCode: 83, ctrlKey: true })).toBe(true);
  });
});

describe("écran 2 : fiche", () => {
  it("brouillon : champs libres, ordre de tabulation Objet, Demandeur, Enregistrer, focus sur Objet", async () => {
    open("/fiche.do?number=D-0002");
    await screen.findByLabelText("Objet");
    expect(document.title).toBe("Fiche dossier");
    expect(field("Objet").value).toBe("Déclaration préalable pour une clôture");
    expect(field("Demandeur").value).toBe("Jean-François L'Hôte");
    expect(field("Objet").tabIndex).toBe(1);
    expect(field("Demandeur").tabIndex).toBe(2);
    expect(screen.getByRole("button", { name: "Enregistrer" }).tabIndex).toBe(3);
    expect(field("Objet").readOnly).toBe(false);
    expect(field("Demandeur").readOnly).toBe(false);
    expect(document.activeElement).toBe(field("Objet"));
    expect(screen.getByText("Brouillon")).toBeTruthy();
    expect(screen.getByText("21/05/2024")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Remise" })).toBeNull();
    expect(field("Objet").getAttribute("maxlength")).toBeNull();
  });

  it("en instruction : demandeur verrouillé, lien Remise", async () => {
    open("/fiche.do?number=D-0003");
    await screen.findByLabelText("Objet");
    expect(field("Demandeur").readOnly).toBe(true);
    expect(field("Objet").readOnly).toBe(false);
    expect(screen.getByRole("button", { name: "Enregistrer" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Remise" }).getAttribute("href")).toBe("/remise.do?number=D-0003");
  });

  it("remis : tout verrouillé, ni bouton ni Ctrl+S, lien Remise ; Ctrl+S n'ouvre pas la boîte du navigateur", async () => {
    open("/fiche.do?number=D-0001");
    await screen.findByLabelText("Objet");
    expect(field("Demandeur").readOnly).toBe(true);
    expect(field("Objet").readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Enregistrer" })).toBeNull();
    expect(screen.getByRole("link", { name: "Remise" })).toBeTruthy();
    const before = legacy.requests.length;
    expect(fireEvent.keyDown(document.body, { key: "s", keyCode: 83, ctrlKey: true })).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(legacy.requests.length).toBe(before);
  });

  it("Ctrl+S enregistre depuis un champ, puis relit la fiche", async () => {
    const user = userEvent.setup();
    open("/fiche.do?number=D-0008");
    await screen.findByLabelText("Objet");
    await user.clear(field("Objet"));
    await user.type(field("Objet"), "Acte de naissance, copie intégrale");
    expect(fireEvent.keyDown(field("Objet"), { key: "S", keyCode: 83, ctrlKey: true, shiftKey: true })).toBe(false);
    await waitFor(() => expect(legacy.requests.some((r) => r.method === "PUT" && r.body.includes("copie intégrale"))).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(field("Objet")));
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("les autres touches ne sont pas interceptées", async () => {
    open("/fiche.do?number=D-0008");
    await screen.findByLabelText("Objet");
    expect(fireEvent.keyDown(document.body, { key: "s", keyCode: 83 })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: "a", keyCode: 65, ctrlKey: true })).toBe(true);
  });

  it("Ctrl+S est rendu au navigateur en quittant la fiche", async () => {
    const user = userEvent.setup();
    open("/fiche.do?number=D-0003");
    await screen.findByLabelText("Objet");
    await user.click(screen.getByRole("link", { name: "Remise" }));
    await screen.findByText(/^(Numéro)$/);
    expect(fireEvent.keyDown(document.body, { key: "s", keyCode: 83, ctrlKey: true })).toBe(true);
  });

  it("saisie refusée : messages, saisie conservée, focus sur Objet, rien d'enregistré", async () => {
    const user = userEvent.setup();
    open("/fiche.do?number=D-0011");
    await screen.findByLabelText("Objet");
    const puts = () => legacy.requests.filter((r) => r.method === "PUT").length;
    const before = puts();
    await user.clear(field("Demandeur"));
    await user.clear(field("Objet"));
    await user.type(field("Objet"), "x");
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect((await screen.findAllByRole("listitem")).map((i) => i.textContent)).toEqual(["Le demandeur est obligatoire."]);
    expect(field("Objet").value).toBe("x");
    expect(field("Demandeur").value).toBe("");
    expect(document.activeElement).toBe(field("Objet"));
    expect(puts()).toBe(before);
    // Entrée dans un champ valide aussi la fiche.
    await user.type(field("Demandeur"), "Françoise{Enter}");
    await waitFor(() => expect(puts()).toBe(before + 1));
    await waitFor(() => expect(screen.queryByRole("listitem")).toBeNull());
  });

  it("numéro inconnu", async () => {
    open("/fiche.do?number=D-4242");
    expect(await screen.findByText("Dossier introuvable.")).toBeTruthy();
  });
});

describe("écran 3 : remise", () => {
  it("brouillon : ne peut pas être remis", async () => {
    open("/remise.do?number=D-0005");
    await screen.findByText(/^(Numéro)$/);
    expect(document.title).toBe("Remise du dossier");
    expect(screen.getByText("Ce dossier ne peut pas être remis")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remettre" })).toBeNull();
    expect(screen.getByText("Gaëlle Le Bihan")).toBeTruthy();
  });

  it("en instruction, un agent voit le message réservé", async () => {
    open("/remise.do?number=D-0009");
    expect(await screen.findByText("Remise réservée aux instructeurs")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remettre" })).toBeNull();
  });

  it("un instructeur remet sans confirmation, puis voit la date et l'accusé de remise", async () => {
    auth = basic("bob", "b");
    const user = userEvent.setup();
    open("/remise.do?number=D-0009");
    await user.click(await screen.findByRole("button", { name: "Remettre" }));
    expect(await screen.findByText("Dossier remis le 03/11/2025")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remettre" })).toBeNull();
    const link = screen.getByRole("link", { name: "Accusé de remise" });
    expect(link.getAttribute("href")).toBe("/accuse-de-remise?numero=D-0009");
    expect(document.body.innerHTML).not.toContain("tok");
    expect(screen.getByText("Remis")).toBeTruthy();
  });

  it("remis : date et accusé", async () => {
    open("/remise.do?number=D-0001");
    expect(await screen.findByText("Dossier remis le 15/07/2024")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Accusé de remise" })).toBeTruthy();
  });
});
