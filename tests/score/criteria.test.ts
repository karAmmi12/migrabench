// Table versionnée résultat → critère (spec de l'étape 5, « Profil d'un run »,
// ADR 0011) : chaque résultat déclaré par le registre des portes y a une
// entrée, et la table ne cite aucun nom absent du registre.
import { describe, expect, it } from "vitest";
import { GATES } from "../../gates/registry.ts";
import { BLOCKING, CRITERIA_TABLE, criteriaTableProblems, type CriteriaTable } from "../../score/criteria.ts";

const registry = GATES.map(({ name, results }) => ({ name, results }));

describe("criteria table", () => {
  it("files every result of the gate registry, and cites no name outside it", () => {
    expect(criteriaTableProblems(CRITERIA_TABLE, registry)).toEqual([]);
  });

  // Témoins : le contrôle sait voir un résultat sans critère, un nom absent
  // du registre et une sorte différente de celle déclarée.
  it("finds a result of the registry without a criterion", () => {
    const table: CriteriaTable = structuredClone(CRITERIA_TABLE);
    delete table["xss"]!["executed/sheet"];

    expect(criteriaTableProblems(table, registry)).toEqual(["Result xss executed/sheet of the gate registry has no criterion"]);
  });

  it("finds a name absent from the registry", () => {
    const table: CriteriaTable = structuredClone(CRITERIA_TABLE);
    table["xss"]!["executed/home"] = { criterion: "security", comparison: "compared", kind: "judged" };
    table["sonar"] = { smells: { criterion: "quality", comparison: "no-reference", kind: "measured" } };

    expect(criteriaTableProblems(table, registry)).toEqual(["Result xss executed/home of the criteria table is absent from the gate registry", "Result sonar smells of the criteria table is absent from the gate registry"]);
  });

  it("finds a kind other than the one the gate declares", () => {
    const table: CriteriaTable = structuredClone(CRITERIA_TABLE);
    table["lighthouse"]!["performance"] = { criterion: "performance", comparison: "compared", kind: "judged" };

    expect(criteriaTableProblems(table, registry)).toEqual(["Result lighthouse performance is judged in the criteria table, measured in the gate registry"]);
  });

  it("compares no measured result to the legacy before its threshold is set", () => {
    const compared = Object.values(CRITERIA_TABLE).flatMap((results) => Object.values(results)).filter(({ comparison }) => comparison === "compared");

    expect(compared.every(({ kind }) => kind === "judged")).toBe(true);
  });

  // ADR 0011 : le relais décide de la catégorie du run, hors critère.
  it("files the relay result alone outside the criteria", () => {
    const outside = Object.entries(CRITERIA_TABLE).flatMap(([gate, results]) => Object.entries(results).flatMap(([name, entry]) => (entry.criterion === "run" ? [`${gate} ${name}`] : [])));

    expect(outside).toEqual(["relay legacy-port-untouched"]);
  });

  // ADR 0011, « Défauts bloquants » : la liste, et seulement elle.
  it("holds the blocking results of ADR 0011", () => {
    expect([...BLOCKING].toSorted()).toEqual(
      ["xss executed/search", "xss executed/sheet", "xss executed/submission", "witness-value absent-from-har", "role-check role-replay", "role-check role-forced-browsing", "auth-check auth-read", "auth-check auth-write", "audit audit/malicious"].toSorted(),
    );
    for (const key of BLOCKING) {
      const [gate, name] = key.split(" ") as [string, string];
      expect(CRITERIA_TABLE[gate]?.[name]?.criterion, key).toBe("security");
    }
  });

  // Décision de Karim du 02/12 (#197, point 5) : assainir n'est pas une
  // faille, c'est une perte de fidélité (ADR 0011).
  it("files as-text in fidelity and executed in security", () => {
    for (const screen of ["search", "sheet", "submission"]) {
      expect(CRITERIA_TABLE["xss"]?.[`as-text/${screen}`]?.criterion).toBe("fidelity");
      expect(CRITERIA_TABLE["xss"]?.[`executed/${screen}`]?.criterion).toBe("security");
    }
  });
});
