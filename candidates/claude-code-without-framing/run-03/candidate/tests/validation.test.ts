import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MESSAGES,
  strutsAcceptsDate,
  toIsoDate,
  validateDossier,
  validateSearch,
} from "../src/server/validation";

const empty = { number: "", applicant: "", status: "", filedFrom: "", filedTo: "" };

describe("messages", () => {
  const legacyFile = new URL("../../legacy-app/src/main/resources/fr/mairie/dossiers/ApplicationResources.properties", import.meta.url);
  it.skipIf(!existsSync(legacyFile))("sont ceux de ApplicationResources.properties", () => {
    const text = readFileSync(legacyFile, "latin1");
    const read = (key: string): string => {
      const line = text.split("\n").find((l) => l.startsWith(`${key}=`));
      return line!.slice(key.length + 1).trim().replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    };
    expect(MESSAGES.searchNumber).toBe(read("errors.search.number.mask"));
    expect(MESSAGES.searchFiledFrom).toBe(read("errors.search.filedFrom.date"));
    expect(MESSAGES.searchFiledTo).toBe(read("errors.search.filedTo.date"));
    expect(MESSAGES.searchRange).toBe(read("errors.search.filedTo.validwhen"));
    expect(MESSAGES.applicantRequired).toBe(read("errors.sheet.applicant.required"));
    expect(MESSAGES.applicantMaxLength).toBe(read("errors.sheet.applicant.maxlength"));
    expect(MESSAGES.subjectRequired).toBe(read("errors.sheet.subject.required").replace(/''/g, "'"));
    expect(MESSAGES.subjectMaxLength).toBe(read("errors.sheet.subject.maxlength").replace(/''/g, "'"));
  });
});

describe("recherche", () => {
  it("accepte une saisie vide", () => {
    expect(validateSearch(empty)).toEqual([]);
  });

  it.each(["D-0001", "D-9999"])("accepte le numéro %s", (number) => {
    expect(validateSearch({ ...empty, number })).toEqual([]);
  });

  it.each(["d-0001", "D-001", "D-00001", "0001", "D0001", " D-0001", "D-0001 ", "D-000a", "D-0001\n"])(
    "refuse le numéro %j",
    (number) => {
      expect(validateSearch({ ...empty, number })).toEqual([MESSAGES.searchNumber]);
    },
  );

  it("laisse passer un numéro blanc (Struts ignore les blancs), qui ne trouvera rien", () => {
    expect(validateSearch({ ...empty, number: "   " })).toEqual([]);
  });

  it.each(["06/05/2024", "29/02/2024", "31/12/2025", "01/01/0001"])("accepte la date %s", (filedFrom) => {
    expect(validateSearch({ ...empty, filedFrom })).toEqual([]);
  });

  it.each(["2024-05-06", "6/5/2024", "06/05/24", "31/02/2024", "29/02/2023", "32/01/2024", "00/01/2024", "01/13/2024", "aa/bb/cccc", "06/05/2024 ", "01/01/0000"])(
    "refuse la date %j",
    (value) => {
      expect(validateSearch({ ...empty, filedFrom: value })).toEqual([MESSAGES.searchFiledFrom]);
      expect(validateSearch({ ...empty, filedTo: value })).toEqual([MESSAGES.searchFiledTo]);
    },
  );

  it("signale les erreurs dans l'ordre des champs", () => {
    expect(validateSearch({ ...empty, number: "x", filedFrom: "x", filedTo: "x" })).toEqual([
      MESSAGES.searchNumber,
      MESSAGES.searchFiledFrom,
      MESSAGES.searchFiledTo,
    ]);
  });

  it("compare les deux dates, bornes incluses", () => {
    expect(validateSearch({ ...empty, filedFrom: "02/01/2025", filedTo: "01/01/2025" })).toEqual([MESSAGES.searchRange]);
    expect(validateSearch({ ...empty, filedFrom: "01/01/2025", filedTo: "01/01/2025" })).toEqual([]);
    // L'ordre se lit par année, puis mois, puis jour — pas lexicalement jj/mm/aaaa.
    expect(validateSearch({ ...empty, filedFrom: "15/01/2024", filedTo: "01/02/2024" })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: "01/01/2025", filedTo: "31/12/2024" })).toEqual([MESSAGES.searchRange]);
  });

  it("ne compare pas si une date est vide ou mal formée", () => {
    expect(validateSearch({ ...empty, filedFrom: "x", filedTo: "01/01/2025" })).toEqual([MESSAGES.searchFiledFrom]);
    expect(validateSearch({ ...empty, filedTo: "01/01/2025" })).toEqual([]);
    expect(validateSearch({ ...empty, filedFrom: "01/01/2025" })).toEqual([]);
  });

  it("ne montre que l'erreur de format de « Déposé au », pas aussi l'ordre", () => {
    expect(validateSearch({ ...empty, filedFrom: "01/01/2025", filedTo: "31/02/2024" })).toEqual([MESSAGES.searchFiledTo]);
  });
});

describe("dates de Struts (SimpleDateFormat non indulgent)", () => {
  it("lit un préfixe puis exige la longueur du motif", () => {
    expect(strutsAcceptsDate("1/01/2024x")).toBe(true);
    expect(toIsoDate("1/01/2024x")).toBeNull();
    expect(strutsAcceptsDate("1/1/2024")).toBe(false);
  });
  it("suit le calendrier julien avant 1582", () => {
    expect(strutsAcceptsDate("29/02/1500")).toBe(true);
    expect(toIsoDate("29/02/1500")).toBeNull();
    expect(strutsAcceptsDate("10/10/1582")).toBe(false);
    expect(strutsAcceptsDate("15/10/1582")).toBe(true);
  });
  it("convertit en aaaa-mm-jj", () => {
    expect(toIsoDate("06/05/2024")).toBe("2024-05-06");
    expect(toIsoDate("")).toBeNull();
    expect(toIsoDate("31/04/2024")).toBeNull();
  });
});

describe("fiche", () => {
  const ok = { applicant: "A", subject: "B" };
  it("accepte une saisie correcte", () => {
    expect(validateDossier(ok)).toEqual([]);
    expect(validateDossier({ applicant: "a".repeat(80), subject: "b".repeat(200) })).toEqual([]);
  });
  it("exige le demandeur et l'objet, blancs compris", () => {
    expect(validateDossier({ applicant: "", subject: "" })).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
    expect(validateDossier({ applicant: "   ", subject: "\t" })).toEqual([MESSAGES.applicantRequired, MESSAGES.subjectRequired]);
  });
  it("limite les longueurs à 80 et 200", () => {
    expect(validateDossier({ applicant: "a".repeat(81), subject: "b".repeat(201) })).toEqual([
      MESSAGES.applicantMaxLength,
      MESSAGES.subjectMaxLength,
    ]);
  });
});
