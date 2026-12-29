// Scan de site/ (#240, spec de l'étape 6, « GitHub Pages », condition 5) :
// ni donnée personnelle ni secret dans les pages publiées.
//
// Fixture : tests/fixtures/site-scan-1e46fb6/, copie du vrai
// site/public.html au commit 1e46fb6 (clean/), et la même page avec les
// témoins de chaque motif (leaky/), en clair et encodés (PROVENANCE.md).
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ROOT } from "../../shared/root.ts";
import { decodeOnce, type Finding, type Pattern, PATTERNS, readSite, type ScanResult, scanFiles, scanSite } from "../../report/site-scan.ts";
import { siteScanCommand } from "../../scripts/site-scan.ts";

const FIXTURE = join(ROOT, "tests/fixtures/site-scan-1e46fb6");
const LEAKY = readFileSync(join(FIXTURE, "leaky/public.html"), "utf8");
const CLEAN = readFileSync(join(FIXTURE, "clean/public.html"), "utf8");
// Valeurs fictives des motifs lus dans l'environnement.
const ENVIRONMENT = { sessionName: "zoemartin", campaignAccounts: ["campagne.temoin@example.org"] };

/** Numéro de la seule ligne de la fixture témoin qui contient le repère. */
function lineOf(marker: string): number {
  const lines = LEAKY.split("\n").flatMap((line, index) => (line.includes(marker) ? [index + 1] : []));
  if (lines.length !== 1) throw new Error(`${marker} is on ${lines.length} lines of the leaky fixture`);
  return lines[0] as number;
}

const at = (marker: string, pattern: Pattern, decoded: boolean): Finding => ({ path: "site/public.html", line: lineOf(marker), pattern, decoded });
/** Constats d'un scan qui doit être évaluable. */
function findingsOf(result: ScanResult): Finding[] {
  if (!result.evaluable) throw new Error(`not evaluable: ${result.reason}`);
  return result.findings;
}
const sorted = (findings: readonly Finding[]) => [...findings].sort((a, b) => a.line - b.line || a.pattern.localeCompare(b.pattern) || Number(a.decoded) - Number(b.decoded));

// Ce que le scan doit trouver dans la fixture témoin, motif par motif.
const FIXED_FINDINGS: Finding[] = [
  at("Journal :", "path /Users/", false),
  at("Image :", "path /home/", false),
  at("Contact :", "email address", false),
  at("Compte de campagne :", "email address", false),
  at("Clé Anthropic", "prefix sk-ant", false),
  at("Clé Google", "prefix AIza", false),
  at("Jeton GitHub classique", "prefix ghp_", false),
  at("grain fin", "prefix github_pat_", false),
  at("En-tête", "Bearer", false),
  at("Entités :", "email address", true),
  at("Entités :", "path /Users/", true),
  at("Entités :", "prefix sk-ant", true),
  at("Entités :", "Bearer", true),
  at("Encodage d'URL", "email address", true),
  at("Encodage d'URL", "path /home/", true),
  at("Encodage d'URL", "prefix ghp_", true),
  at("Encodage d'URL", "prefix AIza", true),
  at("Encodage d'URL", "Bearer", true),
  at("<script", "email address", true),
  at("<script", "prefix github_pat_", true),
  at("<script", "path /Users/", true),
  at("<script", "Bearer", true),
  at("sans point-virgule", "email address", true),
  at("sans point-virgule", "path /home/", true),
];
const ENVIRONMENT_FINDINGS: Finding[] = [
  at("Journal :", "session name", false),
  at("Session ouverte", "session name", false),
  at("Compte de campagne :", "campaign account address", false),
  at("Entités :", "session name", true),
  at("Entités :", "campaign account address", true),
  at("Encodage d'URL", "session name", true),
  at("Encodage d'URL", "campaign account address", true),
  at("<script", "session name", true),
  at("<script", "campaign account address", true),
];

describe("the scan of site/", () => {
  it("finds every pattern of the spec in the witness fixture, in clear and decoded once, and nothing else", () => {
    const findings = findingsOf(scanFiles([{ path: "site/public.html", text: LEAKY }], ENVIRONMENT));
    expect(sorted(findings)).toEqual(sorted([...FIXED_FINDINGS, ...ENVIRONMENT_FINDINGS]));
    // Un témoin par motif, en clair : retirer un motif fait échouer ce test.
    expect(new Set(findings.filter((finding) => !finding.decoded).map((finding) => finding.pattern))).toEqual(new Set(PATTERNS));
  });

  it("applies the fixed patterns alone when no environment is given (CI)", () => {
    expect(sorted(findingsOf(scanFiles([{ path: "site/public.html", text: LEAKY }])))).toEqual(sorted(FIXED_FINDINGS));
  });

  it("finds nothing in the unmodified copy of the real public page (@media is no address)", () => {
    const result = scanFiles([{ path: "site/public.html", text: CLEAN }], ENVIRONMENT);
    expect(result).toEqual({ evaluable: true, files: 1, findings: [] });
  });

  it("takes an address only with a local part: an at-rule or a package scope is none", () => {
    const scan = (text: string) => findingsOf(scanFiles([{ path: "site/a.css", text }])).map((finding) => finding.pattern);
    expect(scan("@media (max-width: 40em) {} @scope.example.org @axe-core/playwright")).toEqual([]);
    expect(scan("x@scope.example.org")).toEqual(["email address"]);
  });

  it("decodes HTML entities, %xx and \\uXXXX once, never twice", () => {
    // Comme Chromium 159 : `;` facultatif après une entité numérique, pas après une entité nommée.
    expect(decodeOnce("a&#64b &#x2Fh &commatd &sol")).toBe("a@b /h &commatd &sol");
    expect(decodeOnce("a&#64;b &#x2F; &commat;&sol;&lowbar;&period;&amp;&hyphen;")).toBe("a@b / @/_.&&hyphen;");
    expect(decodeOnce("%40%2f%2F \\u0040\\u005F")).toBe("@// @_");
    expect(decodeOnce("%26%2364; \\u0025\\u0034\\u0030 &#37;40")).toBe("&#64; %40 %40");
    expect(decodeOnce("&unknown; %zz \\u00zz")).toBe("&unknown; %zz \\u00zz");
  });

  it("is not evaluable when it reads no file, or when an environment pattern is empty", () => {
    expect(scanFiles([])).toEqual({ evaluable: false, reason: "no file read under site/" });
    expect(scanFiles([{ path: "site/.nojekyll", text: "" }])).toEqual({ evaluable: false, reason: "every file read under site/ is empty" });
    expect(scanFiles([{ path: "site/a.html", text: "x" }], { sessionName: "", campaignAccounts: ["x@example.org"] })).toEqual({ evaluable: false, reason: "the session name is empty" });
    expect(scanFiles([{ path: "site/a.html", text: "x" }], { sessionName: "zoe", campaignAccounts: [] })).toEqual({ evaluable: false, reason: "no campaign account address is given" });
    expect(scanFiles([{ path: "site/a.html", text: "x" }], { sessionName: "zoe", campaignAccounts: ["x@example.org", ""] })).toEqual({ evaluable: false, reason: "a campaign account address is empty" });
  });

  it("reads every file of site/, at any depth and of any extension", () => {
    const root = mkdtempSync(join(tmpdir(), "mb-site-scan-"));
    try {
      mkdirSync(join(root, "site/guide/assets"), { recursive: true });
      writeFileSync(join(root, "site/public.html"), "a");
      writeFileSync(join(root, "site/guide/assets/data.json"), "b");
      writeFileSync(join(root, "site/.nojekyll"), "");
      expect(readSite(root).files.map((file) => file.path).toSorted()).toEqual(["site/.nojekyll", "site/guide/assets/data.json", "site/public.html"]);
      expect(scanSite(join(root, "absent"))).toEqual({ evaluable: false, reason: "no file read under site/" });
      // Un lien symbolique n'est pas suivi : le scan ne dit pas réussi sans l'avoir lu.
      symlinkSync(join(root, "site/public.html"), join(root, "site/guide/link.html"));
      expect(scanSite(root)).toEqual({ evaluable: false, reason: "not a regular file, not read: site/guide/link.html" });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("finds none of the fixed patterns in the versioned site/ (the environment patterns are checked by npm run site:scan on the campaign machine)", () => {
    expect(findingsOf(scanSite(ROOT))).toEqual([]);
  });
});

describe("npm run site:scan", () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function siteOf(page: string): string {
    const root = mkdtempSync(join(tmpdir(), "mb-site-scan-"));
    roots.push(root);
    mkdirSync(join(root, "site"));
    cpSync(page, join(root, "site/public.html"));
    return root;
  }

  it("refuses, not evaluable, when the campaign account address is not in the environment", () => {
    const { code, output } = siteScanCommand(siteOf(join(FIXTURE, "clean/public.html")), {}, "zoemartin");
    expect(code).toBe(1);
    expect(output.join("\n")).toContain("MIGRABENCH_CAMPAIGN_ACCOUNT is not set");
  });

  // #297, point 6 : constaté au commit 8180236, le texte littéral de la
  // procédure passait avec le code 0.
  it.each(["<adresse du compte de campagne>", "campagne.temoin", "campagne.temoin@example", " campagne.temoin@example.org", "a@b.org c@d.org", "a@b.org, c@d.org", "a@b.org;c@d.org", "a@b.org,"])("is not evaluable when the campaign account is not an address, never showing it (%s)", (value) => {
    const { code, output } = siteScanCommand(siteOf(join(FIXTURE, "clean/public.html")), { MIGRABENCH_CAMPAIGN_ACCOUNT: value }, ENVIRONMENT.sessionName);
    const shown = output.join("\n");
    expect(code).toBe(1);
    expect(output).toEqual(["MIGRABENCH_CAMPAIGN_ACCOUNT is not a list of email addresses separated by commas, without spaces: the addresses of the campaign accounts cannot be looked for, the scan is not evaluable"]);
    expect(shown).not.toContain(value.trim());
  });

  it("fails on the witness fixture, naming file, line and pattern, never the value found", () => {
    const { code, output } = siteScanCommand(siteOf(join(FIXTURE, "leaky/public.html")), { MIGRABENCH_CAMPAIGN_ACCOUNT: ENVIRONMENT.campaignAccounts[0] }, ENVIRONMENT.sessionName);
    const text = output.join("\n");
    expect(code).toBe(1);
    expect(text).toContain(`site/public.html:${lineOf("Compte de campagne :")} campaign account address`);
    expect(text).toContain(`site/public.html:${lineOf("<script")} session name (decoded once)`);
    for (const value of ["zoemartin", "Zoemartin", "jeanne.temoin", "campagne.temoin", "FAUX", "example.org"]) expect(text).not.toContain(value);
  });

  it("passes on the clean copy, and says how many files it read", () => {
    const { code, output } = siteScanCommand(siteOf(join(FIXTURE, "clean/public.html")), { MIGRABENCH_CAMPAIGN_ACCOUNT: ENVIRONMENT.campaignAccounts[0] }, ENVIRONMENT.sessionName);
    expect(code).toBe(0);
    expect(output).toEqual(["site/: 1 file read, no personal data and no secret (fixed patterns, session name, campaign account address)"]);
  });

  it("looks for every account address of a list, and says how many", () => {
    const other = "autre.temoin@example.org";
    const leaky = siteScanCommand(siteOf(join(FIXTURE, "leaky/public.html")), { MIGRABENCH_CAMPAIGN_ACCOUNT: `${other},${ENVIRONMENT.campaignAccounts[0]}` }, ENVIRONMENT.sessionName);
    expect(leaky.output.join("\n")).toContain(`site/public.html:${lineOf("Compte de campagne :")} campaign account address`);
    const clean = siteScanCommand(siteOf(join(FIXTURE, "clean/public.html")), { MIGRABENCH_CAMPAIGN_ACCOUNT: `${other},${ENVIRONMENT.campaignAccounts[0]}` }, ENVIRONMENT.sessionName);
    expect(clean).toEqual({ code: 0, output: ["site/: 1 file read, no personal data and no secret (fixed patterns, session name, 2 campaign account addresses)"] });
  });

  it("is the npm script", () => {
    const scripts = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
    expect(scripts["site:scan"]).toBe("node scripts/site-scan.ts");
  });
});
