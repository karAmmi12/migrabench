// Page d'accueil du site (#243) : l'adresse nue du site mène aux pages, par des
// liens que le lecteur choisit, jamais par une redirection.
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { generatePages, SITE } from "../../report/generate.ts";
import { TOOL_WORDING } from "../../report/wording.ts";

const HOME = `${SITE}/index.html`;
const pages = generatePages(ROOT);
const html = pages.get(HOME) ?? "";
// Le contenu propre à la page : avant les sections communes du bas.
const own = html.slice(html.indexOf("<main>")).split("<h2>Projet indépendant</h2>")[0] as string;

describe("the home page", () => {
  it("has one title, then says what the site is", () => {
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(own).toContain("<h1>migrabench</h1>");
    expect(own).toContain("banc de mesure");
  });

  it("links to every other generated page, and to nothing else before the common sections", () => {
    const targets = [...own.matchAll(/href="([^"]+)"/g)].map(([, href]) => posix.join(SITE, href as string));
    expect(targets.toSorted()).toEqual([...pages.keys()].filter((path) => path !== HOME).toSorted());
  });

  it("never redirects: no refresh, no script", () => {
    expect(html).toContain("<main>");
    expect(html).not.toMatch(/http-equiv="?refresh|<script|location\s*[.=]/i);
  });

  // Présentation neutre : ni outil nommé, ni chiffre, ni résultat.
  it("names no tool and gives no figure", () => {
    expect(own).toContain("<h1>");
    const text = own.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'");
    for (const name of Object.values(TOOL_WORDING)) expect(text).not.toContain(name.split(" (")[0]);
    expect(text).not.toMatch(/\d/);
  });
});
