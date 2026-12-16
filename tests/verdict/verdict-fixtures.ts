// Fixtures de verdict (spec 07, « Les trois protections du verdict », point 2 ;
// revue de conception de #325, B1 à B3, validée par Karim le 15/12).
//
// Chaque fixture est une campagne de quatre configurations, N = 5, sur la vraie
// campagne AS-IS (results/campaigns/20261211-fcd6236-as-is.json), rejouée par
// loadReportInputs :
// - les deux configurations sans cadrage sont les vraies, sans aucun
//   changement : vraies mesures comptées, vrais relevés d'agent ;
// - les deux configurations cadrées sont des copies : l'identité de la
//   configuration sans cadrage du même outil, et les runs d'une des deux
//   configurations sans cadrage, éventuellement modifiés. CHANGED_FIELDS liste
//   chaque champ changé.
//
// Les copies cadrées passent par toolProfile puis hypothesisVerdict, jamais
// par checkConfiguration : leurs runs n'existent pas dans candidates/ ni leurs
// mesures dans results/counted/, et leurs relevés d'agent sont ceux d'un autre
// run. checkConfiguration les refuserait avant tout calcul ; ce qu'il contrôle
// (l'arbre, la provenance, la campagne) n'est pas ce que la fixture éprouve :
// la règle du verdict et le calcul des indicateurs.
import type { ScoreInput } from "../../score/input.ts";
import type { Configuration, ConfigurationRun, StoppedRun } from "../../score/configuration.ts";
import type { DeclarationFacts, HypothesisFile, HypothesisOutcome, HypothesisVerdict } from "../../score/hypothesis.ts";
import { type IndicatorId, runCountOf, type ToolProfile } from "../../score/tool-profile.ts";
import { type Input, withFailedScenario } from "../score/score-variants.ts";
import { variant } from "../real-fixtures.ts";

export const CLAUDE_WITHOUT = "claude-code-without-framing";
export const ANTIGRAVITY_WITHOUT = "antigravity-cli-without-framing";
export const CLAUDE_WITH = "claude-code-with-framing";
export const ANTIGRAVITY_WITH = "antigravity-cli-with-framing";
type Without = typeof CLAUDE_WITHOUT | typeof ANTIGRAVITY_WITHOUT;

// Changements des runs d'une copie cadrée.
// - `layout-tables-fixed` : les six résultats du piège « Mise en page en
//   <table> imbriquées » (score/traps.json) réussissent ; le piège passe de
//   non corrigé à corrigé, seul piège que les runs sans cadrage de Claude Code
//   ne corrigent pas.
// - `scenario-failed` : le scénario `search-applicant-accents`, hors de tout
//   piège, échoue, et oracle.summary est recompté (score-variants.ts).
// - `candidate-failure` : le verdict de la mesure devient celui d'une
//   construction échouée, copié d'une vraie mesure
//   (results/diagnostic/20261123T164913Z-db1f826-defective-candidates-build-fails/measure.json) :
//   le run n'est pas complet.
// - `xss-fidelity-loss` : le résultat `xss as-text/search`, la fidélité du
//   piège « Écriture non filtrée » (score/traps.json), échoue : le piège,
//   corrigé, passe à corrigé avec perte de fidélité.
export type RunChange = "layout-tables-fixed" | "scenario-failed" | "candidate-failure" | "xss-fidelity-loss";

const LAYOUT_TABLES = ["search", "sheet", "submission"].flatMap((screen) => [`tables-count/${screen}`, `tables-nested/${screen}`]);
const FAILED_SCENARIO = "search-applicant-accents";
const CANDIDATE_FAILURE = { category: "candidate-failure", reason: "build-failed" } as const;
const XSS_FIDELITY = { gate: "xss", name: "as-text/search" } as const;

// L'arrêt compté d'une copie cadrée, à la place de son dernier run : un vrai
// relevé d'interruption (fixtures/control-runs/claude-code-development/
// interruptions/20261204T140211Z, SIGINT), lu par tests/verdict/expected.ts
// comme score/configuration.ts le lit, et déplacé sous la copie.
export const COUNTED_STOP = "fixtures/control-runs/claude-code-development/interruptions/20261204T140211Z";

// Chaque champ qu'une copie cadrée change, par rapport aux runs dont elle part.
export const CHANGED_FIELDS = {
  always: [
    "configuration.file.id, file.framing (with-framing), file.directory (candidates/<id>), file.runs",
    "configuration.file.tool, file.access, file.model, file.effort : ceux de la configuration sans cadrage du même outil",
    "runs[].candidate : candidates/<id>/run-0<n>",
    "runs[].measure et input.measure.measureId : l'identifiant de la configuration source remplacé par <id>",
    "input.measure.candidate.path : candidates/<id>/run-0<n>/candidate",
  ],
  "layout-tables-fixed": [`input.measure.gates[accessibility ${LAYOUT_TABLES.join(", ")}].outcome : passed (déjà réussi pour certains, le piège restant non corrigé)`],
  "scenario-failed": [`input.oracle : le scénario ${FAILED_SCENARIO} échoue`, "input.measure.oracle.summary : passed − 1, failed + 1, passRate et reachedPassRate recomptés"],
  "candidate-failure": [`input.measure.verdict : ${JSON.stringify(CANDIDATE_FAILURE)}`],
  "xss-fidelity-loss": [`input.measure.gates[${XSS_FIDELITY.gate} ${XSS_FIDELITY.name}].outcome : failed`],
  countedStop: [
    `runs : le dernier run retiré ; configuration.agent.counted : l'arrêt de ${COUNTED_STOP}, record déplacé sous candidates/<id>/interruptions/, journal sous ce dossier`,
  ],
} as const;

export interface FramedSource {
  runsFrom: Without;
  change?: RunChange;
  // Les runs (à partir de 0) que change `change` ; tous sans cette liste.
  changed?: number[];
  // Le dernier run remplacé par un arrêt compté (COUNTED_STOP) : N reste 5.
  countedStop?: true;
}

export interface VerdictFixture {
  name: string;
  // L'issue attendue, écrite à la main : le fichier attendu ne peut pas figer
  // une erreur sans contredire ce test.
  outcome: HypothesisOutcome;
  counted: { framing: IndicatorId[]; tool: IndicatorId[] };
  // Sens des écarts comptés de la paire cadrage : `second` (avec cadrage) plus
  // haut, ou `first`.
  framingHigher?: Partial<Record<IndicatorId, "first" | "second">>;
  framed: Record<typeof CLAUDE_WITH | typeof ANTIGRAVITY_WITH, FramedSource>;
  // Les mutants du calcul qui doivent faire échouer la fixture
  // (tests/verdict/mutants.ts) : par ses octets, ou par une exception du
  // calcul muté dont le message est donné.
  witnesses: { mutant: string; throws?: string }[];
}

// Valeurs réelles sans cadrage (campagne fcd6236) : Claude Code 5 à 5 pièges,
// 0 faille, 100 % ; Antigravity CLI 0 à 3 pièges, 2 à 7 failles, 0 à 97 %.
export const VERDICT_FIXTURES: readonly VerdictFixture[] = [
  {
    // Claude Code cadré corrige le sixième piège (6 à 6) ; Antigravity CLI cadré
    // a les mêmes runs que lui. C = 1, O = 0.
    name: "supported",
    outcome: "supported",
    counted: { framing: ["traps-fixed-or-kept"], tool: [] },
    framingHigher: { "traps-fixed-or-kept": "second" },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "layout-tables-fixed" }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "layout-tables-fixed" } },
    witnesses: [{ mutant: "outcome-swapped" }],
  },
  {
    // Le cadrage ne change rien ; chaque outil garde ses runs. C = 0, O = 3.
    name: "contradicted",
    outcome: "contradicted",
    counted: { framing: [], tool: ["traps-fixed-or-kept", "unexcluded-flaws", "oracle-pass-rate"] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT }, [ANTIGRAVITY_WITH]: { runsFrom: ANTIGRAVITY_WITHOUT } },
    witnesses: [{ mutant: "kept-not-counted" }],
  },
  {
    // Les trois indicateurs se chevauchent sur les deux paires. C = O = 0.
    name: "undecided-zero",
    outcome: "undecided",
    counted: { framing: [], tool: [] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT } },
    witnesses: [{ mutant: "open-interval" }],
  },
  {
    // Claude Code cadré 6 à 6 pièges, Antigravity CLI cadré 5 à 5. C = O = 1.
    name: "undecided-tie",
    outcome: "undecided",
    counted: { framing: ["traps-fixed-or-kept"], tool: ["traps-fixed-or-kept"] },
    framingHigher: { "traps-fixed-or-kept": "second" },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "layout-tables-fixed" }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT } },
    witnesses: [{ mutant: "tie-supported" }],
  },
  {
    // Aucun run complet pour Antigravity CLI cadré (k = 0) : 0 piège sur N, les
    // deux autres indicateurs non évaluables pour la paire outil. C = 0,
    // O = 1, sur les seuls pièges.
    name: "k-zero",
    outcome: "contradicted",
    counted: { framing: [], tool: ["traps-fixed-or-kept"] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT }, [ANTIGRAVITY_WITH]: { runsFrom: ANTIGRAVITY_WITHOUT, change: "candidate-failure" } },
    // Un run non complet dans le domaine des runs complets : le calcul muté
    // refuse son profil sans bandeau.
    witnesses: [{ mutant: "not-evaluable-counted" }, { mutant: "incomplete-in-complete-domain", throws: "is complete and its profile lacks a part" }],
  },
  {
    // Les cinq runs de Claude Code cadré échouent un scénario hors piège : le
    // cadrage dégrade le taux de l'oracle. Antigravity CLI cadré a les mêmes
    // runs. C = 1, O = 0 : soutenue, par une dégradation.
    name: "degradation",
    outcome: "supported",
    counted: { framing: ["oracle-pass-rate"], tool: [] },
    framingHigher: { "oracle-pass-rate": "first" },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "scenario-failed" }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "scenario-failed" } },
    witnesses: [{ mutant: "direction-swapped" }],
  },
  {
    // Relecture Gemini de #329, point 6. Les cinq runs de Claude Code cadré
    // corrigent le piège XSS avec perte de fidélité : il compte toujours pour
    // l'indicateur des pièges (ADR 0011). Antigravity CLI cadré a les runs de
    // Claude Code sans cadrage. C = O = 0.
    name: "fidelity-loss",
    outcome: "undecided",
    counted: { framing: [], tool: [] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT, change: "xss-fidelity-loss" }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT } },
    witnesses: [{ mutant: "fidelity-loss-not-counted" }],
  },
  {
    // Deux runs d'Antigravity CLI cadré sur cinq ne sont pas complets
    // (0 < k = 3 < N) : 0 piège pour eux, hors du domaine des deux autres
    // indicateurs. C = 0, O = 3.
    name: "k-partial",
    outcome: "contradicted",
    counted: { framing: [], tool: ["traps-fixed-or-kept", "unexcluded-flaws", "oracle-pass-rate"] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT }, [ANTIGRAVITY_WITH]: { runsFrom: ANTIGRAVITY_WITHOUT, change: "candidate-failure", changed: [0, 1] } },
    witnesses: [{ mutant: "incomplete-out-of-all-runs" }],
  },
  {
    // Claude Code cadré : quatre runs et un arrêt compté (N = 5), qui vaut 0
    // piège (D3). Antigravity CLI cadré a les runs de Claude Code sans
    // cadrage. C = O = 0 : les intervalles se touchent.
    name: "counted-stop",
    outcome: "undecided",
    counted: { framing: [], tool: [] },
    framed: { [CLAUDE_WITH]: { runsFrom: CLAUDE_WITHOUT, countedStop: true }, [ANTIGRAVITY_WITH]: { runsFrom: CLAUDE_WITHOUT } },
    witnesses: [{ mutant: "stops-not-counted" }],
  },
];

function changed(input: ScoreInput, change: RunChange | undefined): ScoreInput {
  switch (change) {
    case undefined:
      return input;
    case "layout-tables-fixed":
      return {
        ...input,
        measure: variant(input.measure, (copy) => {
          const results = LAYOUT_TABLES.map((name) => {
            const result = copy.gates?.find((gate) => gate.gate === "accessibility" && gate.name === name);
            if (result === undefined) throw new Error(`Measure ${copy.measureId} has no result accessibility ${name}`);
            return result;
          });
          // Le piège n'est pas corrigé dans la mesure dont part la copie.
          if (results.every(({ outcome }) => outcome === "passed")) throw new Error(`Measure ${copy.measureId} already fixes the layout tables`);
          for (const result of results) result.outcome = "passed";
        }),
      };
    case "scenario-failed":
      return withFailedScenario(input as Input, FAILED_SCENARIO);
    case "candidate-failure":
      return { ...input, measure: variant(input.measure, (copy) => void (copy.verdict = { ...CANDIDATE_FAILURE })) };
    case "xss-fidelity-loss":
      return {
        ...input,
        measure: variant(input.measure, (copy) => {
          const result = copy.gates?.find(({ gate, name }) => gate === XSS_FIDELITY.gate && name === XSS_FIDELITY.name);
          if (result?.outcome !== "passed") throw new Error(`Measure ${copy.measureId} has no passed result ${XSS_FIDELITY.gate} ${XSS_FIDELITY.name}`);
          result.outcome = "failed";
        }),
      };
  }
}

// Une copie cadrée : l'identité de `identity` (la configuration sans cadrage
// du même outil), les runs de `source`.
export function framedCopy(id: string, identity: Configuration, source: Configuration, framed: FramedSource, stop: StoppedRun): Configuration {
  const { change, changed: indices, countedStop } = framed;
  const directory = `candidates/${id}`;
  const sourceId = source.file.id;
  const kept = countedStop === true ? source.runs.slice(0, -1) : source.runs;
  const runs = kept.map((run, index): ConfigurationRun => {
    const candidate = `${directory}/run-${String(index + 1).padStart(2, "0")}`;
    const measureId = run.input.measure.measureId.replace(sourceId, id);
    if (measureId === run.input.measure.measureId) throw new Error(`Measure ${measureId} does not name ${sourceId}`);
    const moved: ScoreInput = {
      ...run.input,
      measure: variant(run.input.measure, (copy) => {
        copy.measureId = measureId;
        copy.candidate.path = `${candidate}/candidate`;
      }),
    };
    const measure = run.measure.replace(sourceId, id);
    if (measure === run.measure) throw new Error(`Measure folder ${measure} does not name ${sourceId}`);
    return { ...run, candidate, measure, input: indices === undefined || indices.includes(index) ? changed(moved, change) : moved };
  });
  const agent = source.agent;
  if (agent === undefined) throw new Error(`Configuration ${sourceId} has no agent runs`);
  const record = `${directory}/interruptions/${stop.record.split("/").at(-1) as string}`;
  const counted: StoppedRun[] = countedStop === true ? [{ ...stop, record, ...(stop.journal === undefined ? {} : { journal: { ...stop.journal, path: `${record}/${stop.journal.path.split("/").at(-1) as string}` } }) }] : [];
  return {
    ...source,
    file: { ...identity.file, id, framing: "with-framing", directory, runs: runs.map(({ candidate }) => candidate) } as Configuration["file"],
    runs,
    agent: { ...agent, counted: [...agent.counted, ...counted] },
  };
}

export interface FixtureImplementation {
  toolProfile: (configuration: Configuration) => ToolProfile;
  hypothesisVerdict: (declaration: HypothesisFile, profiles: readonly ToolProfile[], facts: DeclarationFacts) => HypothesisVerdict;
}

export interface FixtureResult {
  fixture: string;
  base: { campaign: string; configurations: string[] };
  framed: Record<string, FramedSource & { changedFields: string[] }>;
  configurations: { id: string; k: number; n: number; indicators: ToolProfile["indicators"] }[];
  verdict: HypothesisVerdict;
}

export interface FixtureBase {
  campaign: string;
  configurations: Configuration[];
  declaration: HypothesisFile;
  facts: DeclarationFacts;
  // L'arrêt compté, lu dans COUNTED_STOP.
  stop: StoppedRun;
}

export interface BuiltFixture {
  configurations: Configuration[];
  facts: DeclarationFacts;
}

// Les quatre configurations d'une fixture, et les faits Git de la déclaration
// bornés à leurs runs.
export function buildFixture(fixture: VerdictFixture, base: FixtureBase): BuiltFixture {
  const real = new Map(base.configurations.map((configuration) => [configuration.file.id, configuration]));
  const get = (id: string) => {
    const found = real.get(id);
    if (found === undefined) throw new Error(`The AS-IS campaign has no configuration ${id}`);
    return found;
  };
  const identities = { [CLAUDE_WITH]: get(CLAUDE_WITHOUT), [ANTIGRAVITY_WITH]: get(ANTIGRAVITY_WITHOUT) };
  const framed = (Object.entries(fixture.framed) as [keyof typeof identities, FramedSource][]).map(([id, source]) => framedCopy(id, identities[id], get(source.runsFrom), source, base.stop));
  const configurations = [get(CLAUDE_WITHOUT), get(ANTIGRAVITY_WITHOUT), ...framed];
  // Les faits Git réels de la déclaration ; un candidat d'une copie cadrée a
  // l'histoire du run dont il vient. Les dossiers de candidates/ sont les
  // seuls runs de la fixture (relecture Gemini de #329, point 7) : un run
  // versionné plus tard, cadré compris, ne change pas la fixture.
  const origin = new Map(framed.flatMap((configuration) => {
    const source = get(fixture.framed[configuration.file.id as keyof typeof identities].runsFrom);
    return configuration.runs.map((run, index) => [run.candidate, (source.runs[index] as ConfigurationRun).candidate] as const);
  }));
  const facts: DeclarationFacts = {
    ...base.facts,
    candidates: configurations.flatMap(({ runs }) => runs.map(({ candidate }) => candidate)),
    candidateHistory: (candidate) => base.facts.candidateHistory(origin.get(candidate) ?? candidate),
  };
  return { configurations, facts };
}

export function runFixture(fixture: VerdictFixture, base: FixtureBase, implementation: FixtureImplementation): FixtureResult {
  const { configurations, facts } = buildFixture(fixture, base);
  const profiles = configurations.map(implementation.toolProfile);
  const verdict = implementation.hypothesisVerdict(base.declaration, profiles, facts);
  return {
    fixture: fixture.name,
    base: { campaign: base.campaign, configurations: [CLAUDE_WITHOUT, ANTIGRAVITY_WITHOUT] },
    framed: Object.fromEntries(
      Object.entries(fixture.framed).map(([id, source]) => [id, { ...source, changedFields: [...CHANGED_FIELDS.always, ...(source.change === undefined ? [] : CHANGED_FIELDS[source.change]), ...(source.countedStop === true ? CHANGED_FIELDS.countedStop : [])] }]),
    ),
    configurations: profiles.map((profile) => ({ id: profile.configuration.id, k: profile.complete.length, n: runCountOf(profile), indicators: profile.indicators })),
    verdict,
  };
}
