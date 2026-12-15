// Date figée de la pile fournie (#311, cas 4 ; arbitrage de Karim du 15/12) :
// la date de la mesure plus 7 jours, même jour de la semaine. Dans la copie
// expurgée, l'horloge figée ne sert qu'à dater une remise : aucun écran,
// aucune réponse de l'API et aucun jeu de données ne lit l'heure autrement.
// Ce test le prouve sur les sources que construit la pile ; le test sur la
// vraie pile vérifie la date d'une remise.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import { expurgate, readLegacyFiles } from "../../scripts/legacy-copy.ts";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { ROOT } from "../../shared/root.ts";

const copy = expurgate(readLegacyFiles(ROOT)).filter((file) => /\.(java|jsp|xml|properties)$/.test(file.path) && !file.path.startsWith("src/test/"));
// Toute lecture de l'heure en Java 8 et en JSP.
const TIME_SOURCES = /\b(LocalDate|LocalDateTime|LocalTime|ZonedDateTime|OffsetDateTime|Instant|Year|YearMonth|MonthDay)\.now\s*\(|new\s+(java\.util\.)?Date\s*\(|new\s+(java\.util\.)?GregorianCalendar\s*\(|new\s+java\.sql\.(Date|Timestamp)\s*\(|System\.(currentTimeMillis|nanoTime)\s*\(|Calendar\.getInstance\s*\(|Clock\.(system\w*|tick\w*)\s*\(|\bclock\s*\.\s*(instant|millis)\s*\(|<jsp:useBean[^>]*java\.util\.Date|<fmt:formatDate[^>]*value="\$\{now/g;

describe("the frozen date of the provided stack", () => {
  it("is the date of the measure plus 7 days", () => {
    const measure = parseEnv(readFileSync(join(ROOT, ".env"), "utf8"))["FROZEN_DATE"]!;
    const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8")).frozenDate;
    expect(Date.parse(`${stack}T00:00:00Z`) - Date.parse(`${measure}T00:00:00Z`)).toBe(7 * 86_400_000);
  });

  it("is read once in the sources of the stack: to date a submission", () => {
    const reads = copy.flatMap((file) => [...file.content.matchAll(TIME_SOURCES)].map((match) => `${file.path}: ${file.content.slice(file.content.lastIndexOf("\n", match.index) + 1, file.content.indexOf("\n", match.index)).trim()}`));
    expect(reads).toEqual(["src/main/java/fr/mairie/dossiers/service/DossierService.java: Dossier submitted = current.withSubmission(LocalDate.now(clock));"]);
  });

  it("detects another read of the time (witness)", () => {
    const planted = ["boolean late = filedOn.isBefore(LocalDate.now(clock).minusDays(30));", "long t = System.currentTimeMillis();", "Calendar c = new GregorianCalendar();", "Clock c = Clock.systemDefaultZone();", "Date d = new Date(0L);", "Calendar c = Calendar.getInstance();", '<jsp:useBean id="now" class="java.util.Date"/>'];
    for (const line of planted) expect([...line.matchAll(TIME_SOURCES)], line).toHaveLength(1);
  });

  it("is used by the service on the submission line only, besides its declaration and its constructor", () => {
    const service = copy.find((file) => file.path.endsWith("service/DossierService.java"))!.content;
    const declaration = /^(private final Clock clock;|\/\*\* @param clock .*\*\/|public DossierService\(List<Dossier> dossiers, Clock clock\) \{|this\.clock = clock;)$/;
    const uses = service.split("\n").map((line) => line.trim()).filter((line) => /\bclock\b/.test(line) && !declaration.test(line));
    expect(uses).toEqual(["Dossier submitted = current.withSubmission(LocalDate.now(clock));"]);
  });
});
