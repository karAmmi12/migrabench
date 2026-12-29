// Page publique du rapport (#203) : pour un lecteur non technique, lisible
// sans explication orale. Chaque valeur renvoie à sa mesure dans la page
// technique ; le commit du banc et celui de la déclaration des indicateurs
// principaux sont dans la section « Traçabilité », en bas de page. Une
// campagne de démonstration est annoncée en tête. Mise en forme seulement :
// tout vient du modèle (report/model.ts), donc de score/.
import { CRITERIA, type Criterion } from "../score/criteria.ts";
import { type AuditLine, type CriterionState, type ProfileLine, type RunProfile, stateOfComparisons } from "../score/profile.ts";
import type { LaunchFramingUsage, IndicatorId } from "../score/tool-profile.ts";
import { ScoreError } from "../score/input.ts";
import { type TrapToFix, TRAPS, trapCriteria } from "../score/traps.ts";
import { medianOf } from "../score/campaign.ts";
import type { LighthouseMetric } from "../score/campaign.ts";
import type { CostKey } from "../score/cost.ts";
import type { CostLine, DefectRef } from "../score/tool-profile.ts";
import { defectsByOutcome } from "./defects.ts";
import { commitLink, escapeHtml, fileLink, formatCount, formatDollars, formatDuration, formatNumber, formatPercent, LIMITS_ANCHOR, link, measureAnchor, page, PUBLIC_PAGE, TECHNICAL_PAGE } from "./html.ts";
import type { LaunchQueue } from "./launch-queue.ts";
import { type MeasureEntry, type ReferenceEntry, type ReportModel, type ReportSection } from "./model.ts";
import { isUnchecked, notEvaluableRuns, resultUnproven, uncheckedTrapRuns } from "./unchecked.ts";
import { countedStops, runCount, runNumber, runOrder } from "./runs.ts";
import { ALSO_MEASURED, ANTHROPIC_CONSUMER_TERMS, ASPECT_STATE_WORDING, ASPECTS, FRAMING_WORDING, manualFigure, type Aspect, aspectOf, AUDIT_CATEGORY_WORDING, BLOCKING_WORDING, COST_REASON_WORDING, COST_WORDING, CRITERION_WORDING, EVIDENCE_WORDING, FIDELITY_LOSS_WORDING, LIGHTHOUSE_COMPARISON_WORDING, LIGHTHOUSE_WORDING, ANTHROPIC_USAGE_POLICY, GEMINI_TERMS, INDEPENDENT, NOT_COMPLETE_WORDING, NOT_EVALUABLE_WORDING, NOT_READ_YET, NO_SPEED_THRESHOLD, OWN_ACCOUNTS, PRICE_BASIS, PRICE_BASIS_FULL, PRICE_UNIT, PRICE_RANGES, resultLabel, scenarioLabel, STATE_WORDING, TOOL_WORDING, TRAP_FAMILY_WORDING, TRAP_STATE_WORDING, TRAP_WORDING, WRITTEN_WITH } from "./wording.ts";

export const PUBLIC_TITLE = "migrabench : des agents IA face à la migration d'une application ancienne";

export function renderPublic(model: ReportModel): string {
  const parts = [
    `<h1>${escapeHtml(PUBLIC_TITLE)}</h1>`,
    ...(model.demonstration ? [demonstrationBanner(model)] : []),
    notReadYet(),
    // Avant tout chiffre (relecture de #301).
    notCompared(model),
    introduction(model),
    hypothesis(model),
    ...model.sections.map((section) => sectionHtml(model, section)),
    limits(model),
    lexicon(),
    authorship(),
    traceability(model),
  ];
  return page(PUBLIC_TITLE, parts.filter((part) => part !== "").join("\n"));
}

// Sous le titre de la page d'accueil, de la page publique et de chaque page du guide (#242).
export function notReadYet(): string {
  return `<p><strong>Limite :</strong> ${escapeHtml(NOT_READ_YET)}</p>`;
}

export function demonstrationBanner(model: ReportModel): string {
  const measured = model.sections.map((section) => `${subject(section)} a été mesuré ${escapeHtml(count(section.measures.length, "fois", "fois"))}`).join(" ; ");
  return [
    '<div class="banner" role="note">',
    "<p><strong>Campagne de démonstration : mesures de diagnostic, aucune conclusion.</strong></p>",
    `<p>Le candidat montré ici est un candidat d'essai, fabriqué pour mettre au point le banc de mesure avant la vraie campagne : il n'est jamais compté. ${measured} : ce sont des mesures répétées du même candidat, pas des essais successifs d'un outil. Cette page montre à quoi ressembleront les résultats ; elle ne dit rien de la qualité d'un outil.</p>`,
    "</div>",
  ].join("\n");
}

// « Le candidat d'essai X, produit par Claude Code (Anthropic) le 26/11/2026, ».
function subject(section: ReportSection): string {
  const label = `${section.label.charAt(0).toLowerCase()}${section.label.slice(1)}`;
  const { producedBy } = section;
  if (producedBy === undefined) return `Le ${escapeHtml(label)}`;
  return `Le ${escapeHtml(label)}, produit par ${escapeHtml(TOOL_WORDING[producedBy.tool] ?? producedBy.tool)} le ${escapeHtml(frenchDate(producedBy.startedAt))},`;
}

// « 2026-11-26T15:45:46Z » → « 26/11/2026 » (jour UTC).
export function frenchDate(iso: string): string {
  const [year, month, day] = new Date(iso).toISOString().slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function traceability(model: ReportModel): string {
  return [
    "<h2>Traçabilité</h2>",
    '<p class="meta">',
    `Commit du banc de mesure : ${commitLink(model.benchCommit)}. `,
    `Indicateurs principaux déclarés dans ${fileLink(model.declaration.file)}, au commit ${commitLink(model.declaration.commit)}. `,
    `Chaque valeur de cette page renvoie à sa mesure dans la ${link(TECHNICAL_PAGE, "page technique")}, qui donne aussi la campagne, l'étalonnage et l'exécution de chaque mesure.`,
    "</p>",
  ].join("");
}

function introduction(model: ReportModel): string {
  const references = model.campaign.references;
  const scenarios = references.flatMap((reference) => (reference.scenarios === undefined ? [] : [reference.scenarios]));
  return [
    "<h2>Ce que mesure cette page</h2>",
    "<p>Une administration utilise une application web ancienne (Java, Struts 1, pages JSP). On demande à un agent d'intelligence artificielle de la réécrire avec des technologies actuelles. Chaque réécriture s'appelle un <strong>candidat</strong>.</p>",
    `<p>Le banc fait tourner l'application originale et chaque candidat dans les mêmes conditions, puis les compare sur ${escapeHtml(String(CRITERIA.length))} critères : ${CRITERIA.map((criterion) => escapeHtml(CRITERION_WORDING[criterion].name.toLowerCase())).join(", ")}. L'original a été mesuré ${escapeHtml(count(references.length, "fois", "fois"))} (${referenceLinks(references, references)})${scenarios.length === 0 ? "" : `, et chaque mesure rejoue ${escapeHtml(rangeOf(scenarios, String))} scénarios d'usage`}.</p>`,
    "<p>L'original contient des <strong>pièges</strong> posés exprès : des défauts qu'une bonne migration doit corriger, et des comportements discrets qu'elle doit garder. Aucun nombre global ne résume un candidat : une bonne note ailleurs ne compense jamais une faille.</p>",
  ].join("\n");
}

function hypothesis(model: ReportModel): string {
  const status = model.hypothesis;
  // « Pas de verdict » plutôt que « refusé », qui se lirait « hypothèse
  // rejetée » (relecture de Karim, point 1).
  // Sans aucune configuration cadrée, l'hypothèse n'est pas testée (#240,
  // point 12). Tout autre refus garde son texte : il ne se maquille pas.
  const untested = status.status === "refused-no-run" && model.sections.length > 0 && model.sections.every((section) => section.declared?.framing === "without-framing");
  const verdict = untested
    ? "<strong>Non testée à ce stade</strong> : aucun run avec cadrage."
    : status.status === "refused-demonstration"
      ? "<strong>Pas de verdict : campagne de démonstration.</strong>"
      : status.status === "refused-no-run"
        ? `<strong>Pas de verdict : une configuration comparée n'a aucun run.</strong> La raison est dans la ${link(TECHNICAL_PAGE, "page technique")}.`
        : status.status === "refused"
        ? `<strong>Pas de verdict : le banc ne peut pas encore trancher.</strong> La raison est dans la ${link(TECHNICAL_PAGE, "page technique")}.`
        : `<strong>Verdict :</strong> <span class="${status.verdict.outcome === "undecided" ? "neutral" : "good"}">${escapeHtml(OUTCOME_WORDING[status.verdict.outcome])}</span>`;
  return [
    "<h2>L'hypothèse testée</h2>",
    '<div class="box">',
    "<p><strong>Hypothèse :</strong> pour réussir une migration, la façon de cadrer l'agent (les consignes et outils qu'on lui donne) compte plus que le choix de l'outil.</p>",
    `<p>${verdict}</p>`,
    status.status === "refused-demonstration" ? "<p class=\"small\">Une campagne de démonstration ne tranche jamais l'hypothèse : le banc refuse de calculer un verdict sur elle.</p>" : "",
    untested ? '<p class="small">Cadrer l\'agent reste une piste non testée : rien dans cette page ne dit si cela aide.</p>' : "",
    "</div>",
  ].join("\n");
}

const OUTCOME_WORDING = { supported: "hypothèse soutenue", contradicted: "hypothèse contredite", undecided: "non tranchée" } as const;

function sectionHtml(model: ReportModel, section: ReportSection): string {
  const { profile } = section;
  const unit = unitOf(section);
  const n = runCount(section);
  // Dans l'ordre des runs, comme les tableaux (dernière relecture de #287,
  // point 2) ; un run non complet hors de cet ordre refuse.
  const notCompleteIds = new Set(Object.values(profile.notComplete).flat());
  const notComplete = runOrder(section).filter((id) => notCompleteIds.has(id));
  if (notComplete.length !== notCompleteIds.size) throw new Error(`Section ${section.label} has runs that are not complete outside its order of runs`);
  return [
    `<h2>${escapeHtml(toolTitle(section))}</h2>`,
    ...(section.declared === undefined ? [] : [`<p class="small">Accès : ${escapeHtml(section.declared.offer)}.${priceRange(section) === undefined ? "" : ` Gamme de prix du modèle, en entrée et en sortie par million de jetons : ${escapeHtml(`${priceRange(section)} (${PRICE_BASIS_FULL})`)}.`}</p>`]),
    ...[counters(section)].filter((part) => part !== ""),
    `<p>${escapeHtml(count(n, unit.one, unit.many))} ; ${profile.complete.length === 0 ? noComplete(section) : `${escapeHtml(count(profile.complete.length, completeWord(section, 1), completeWord(section, 2)))} : l'application a été construite et a démarré. Cela ne dit pas que ses scénarios ont pu être joués : voir « Scénarios d'usage, run par run »`}${notComplete.length === 0 ? "" : ` (non complètes : ${runLinks(section, notComplete)})`}.</p>`,
    scenariosTable(section),
    comparisonTable(section),
    ...[quotaBlock(section)].filter((part) => part !== ""),
    flawsTable(model, section),
    componentsTable(model, section),
    trapsTable(model, section),
    keyNumbers(model, section),
    introducedDefects(section),
  ].join("\n");
}

function comparisonTable(section: ReportSection): string {
  const rows = CRITERIA.map((criterion) => {
    const wording = CRITERION_WORDING[criterion];
    return `<tr><th scope="row">${escapeHtml(wording.name)}</th><td>${escapeHtml(wording.question)}</td><td>${criterionCell(section, criterion)}</td></tr>`;
  });
  return [
    `<h3>Tableau comparatif : ${escapeHtml(candidates(section))} face à l'original${modelTag(section)}</h3>`,
    `<table><thead><tr><th scope="col">Critère</th><th scope="col">La question</th><th scope="col">Résultat ${section.kind === "demonstration" ? "du candidat" : "des candidats"} (${escapeHtml(completeWord(section, 2))})${modelTag(section)}</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    "<p class=\"small\">« Non vérifié » : le banc n'a pas pu aller jusqu'à la vérification de toute la partie dans ces runs. Un point non vérifié ne compte jamais comme une réussite, et l'état affiché à côté n'est pas un constat sur lui.</p>",
    "<p class=\"small\">Chaque case donne l'état d'ensemble du critère, mesure par mesure, puis le détail de ses parties. « Pas de comparaison possible » : l'original ne peut pas être mesuré de la même façon (le poids du code envoyé au navigateur, la vérification des types et les motifs de code dangereux ne s'appliquent qu'au code JavaScript du candidat). Le coût n'a pas d'original à qui se comparer : l'application ancienne n'a pas été écrite par un agent. La vitesse varie d'une mesure à l'autre : elle ne compte pas dans l'état d'ensemble, et se juge sur toutes les mesures à la fois, la médiane du candidat face à la plage de l'original. Le banc n'a pas encore fixé l'écart qui ferait un vrai progrès : « plus rapide » veut dire seulement « en dehors de la plage de l'original, du bon côté », même de peu (voir « Quelques chiffres »).</p>",
  ].join("\n");
}

// Case d'un critère : son état (score/), avec la nuance d'un piège raté
// quand il est « mieux » (point 8), puis l'état de chacune de ses parties
// (points 2 et 3). Un critère sans aucun résultat n'est pas encore mesuré.
function criterionCell(section: ReportSection, criterion: Criterion): string {
  if (criterion === "cost") return costCell(section);
  const { profile } = section;
  const completes = completeRuns(section);
  if (completes.length === 0) return `<span class="neutral">${noComplete(section)}</span>`;
  if (completes.every((run) => criterionOf(run, criterion).results.length === 0)) return `<span class="neutral">pas encore mesuré par le banc</span> ${share(section, profile.complete)}`;
  const headline = (Object.entries(profile.criteria[criterion]) as [CriterionState, string[]][])
    .filter(([, ids]) => ids.length > 0)
    .flatMap(([state, ids]) => {
      // Jamais de vert pour un run qui garde une faille, ou un point que rien
      // n'a permis de vérifier (relecture de #301) : l'état du score reste
      // affiché, sans couleur.
      const flawed = criterion === "security" ? ids.filter((id) => flawedRuns(section).has(id)) : [];
      // Un état qui repose en partie sur un piège non vérifié ne se dit pas non
      // plus, sauf « moins bien » (dernière relecture de #301).
      const unproven = criterion === "security" || state === "worse" ? [] : ids.filter((id) => unprovenTraps(section, criterion, id).length > 0);
      return [
        { state, ids: flawed, kind: "flaw" },
        { state, ids: unproven, kind: "unproven" },
        { state, ids: ids.filter((id) => !flawed.includes(id) && !unproven.includes(id)), kind: "state" },
      ].filter((group) => group.ids.length > 0);
    })
    .map(({ state, ids, kind }) => {
      if (kind === "unproven") {
        const names = [...new Set(ids.flatMap((id) => unprovenTraps(section, criterion, id)))].map((trap) => (TRAP_WORDING[trap]?.name ?? trap).toLowerCase());
        return `<span class="neutral">${escapeHtml(`non vérifié, en tout ou partie (${names.join(" ; ")}) : pas d'état d'ensemble`)}</span> ${share(section, ids)}`;
      }
      const nuance = state === "better" || state === "mixed" ? missedTraps(section, criterion, ids) : "";
      // Sans état d'ensemble, le détail des parties dit ce qui se compare.
      const text = state === "no-reference" ? NO_OVERALL_STATE : STATE_WORDING[state].text;
      const after = `${nuance === "" ? "" : escapeHtml(`, ${nuance},`)} ${share(section, ids)}`;
      if (kind === "flaw") return `<span class="bad">${FLAWED}</span>, <span class="neutral">état d'ensemble du critère : ${escapeHtml(text)}</span>${after}`;
      return `<span class="${STATE_WORDING[state].tone}">${escapeHtml(text)}</span>${after}`;
    });
  const aspects = ASPECTS.filter((aspect) => aspect.criterion === criterion)
    .map((aspect) => (aspect.id === "speed" ? speedText(section) : aspectText(section, aspect, completes)))
    .filter((text) => text !== undefined);
  return [headline.join("<br>"), ...(aspects.length === 0 ? [] : [`<ul class="small">${aspects.map((text) => `<li>${text}</li>`).join("")}</ul>`])].join("\n");
}

const FLAWED = "au moins une faille constatée, non exclue ou non vérifiée";

// Les runs complets qui gardent une faille constatée ou non exclue, ou dont un
// piège de sécurité n'a pas pu être vérifié.
function flawedRuns(section: ReportSection): Set<string> {
  return new Set(section.profile.blocking.flatMap(({ gate, name, found, notExcluded }) => [...found, ...notExcluded, ...blindRuns(section, `${gate} ${name}`)]));
}

const TRAPS_TO_FIX = TRAPS.traps.filter((trap): trap is TrapToFix => trap.family === "to-fix");

// Les pièges à corriger d'un critère dont un résultat n'a rien prouvé dans ce run.
function unprovenTraps(section: ReportSection, criterion: Criterion, measureId: string): string[] {
  const run = completeRuns(section).find((entry) => entry.run.measureId === measureId);
  if (run === undefined) return [];
  return TRAPS_TO_FIX.filter((trap) => trapCriteria(trap).includes(criterion) && trapUnproven(section, trap, run)).map(({ id }) => id);
}

// Piège non vérifié d'après le score, ou dont une recherche vide a fait réussir
// un résultat alors qu'un autre a échoué pour de bon.
function trapUnproven(section: ReportSection, trap: TrapToFix, run: RunProfile): boolean {
  return uncheckedTrapRuns(section, trap.id).includes(run.run.measureId) || (run.traps ?? []).some((line) => line.trap === trap.id && line.causes.some(({ reason }) => reason === "empty-search"));
}

// Les runs où une faille n'a pas été relevée, alors que ce résultat même n'a
// rien prouvé : ni ceux d'un autre résultat du même piège, ni ceux que le score
// compte déjà comme constatés ou non exclus (dernière relecture de #301).
function blindRuns(section: ReportSection, key: string): string[] {
  const line = section.profile.blocking.find(({ gate, name }) => `${gate} ${name}` === key);
  if (line === undefined) return [];
  return completeRuns(section)
    .filter((run) => TRAPS_TO_FIX.some((trap) => resultUnproven(run, trap, line)))
    .map(({ run }) => run.measureId)
    .filter((id) => !line.found.includes(id) && !line.notExcluded.includes(id));
}

// Les mêmes, tous résultats confondus, dans l'ordre des runs complets.
function sectionBlindRuns(section: ReportSection): string[] {
  return section.profile.complete.filter((id) => section.profile.blocking.some(({ gate, name }) => blindRuns(section, `${gate} ${name}`).includes(id)));
}

// Case du coût (#225) : l'original n'a pas d'agent, donc aucune comparaison ;
// les valeurs propres du candidat, sur tous les lancements de l'agent, runs
// non complets compris.
function costCell(section: ReportSection): string {
  const { runs, lines } = section.profile.cost;
  const measureIds = runs.flatMap(launchIds);
  const model = withModel(section);
  const launches = runs.length === 1 && measureIds.length > 1 ? `un seul lancement de l'agent, le même pour ${measureIds.length} ${unitOf(section).many}` : count(runs.length, "lancement de l'agent", "lancements de l'agent");
  const items = lines.map((line) => `<li>${escapeHtml(`${COST_WORDING[line.key]} : ${costText(line)}${model === "" ? "" : ` (${section.declared?.model})`}`)}</li>`);
  const reasons = new Map<string, string[]>();
  for (const run of runs) for (const reason of run.cost.notMeasured) reasons.set(reason, [...(reasons.get(reason) ?? []), ...launchIds(run)]);
  const why = [...reasons].map(([reason, ids]) => `<br><span class="neutral">non mesuré : ${escapeHtml(COST_REASON_WORDING[reason as keyof typeof COST_REASON_WORDING])}</span> <span class="runs">${runLinks(section, ids)}</span>`);
  return [`<span class="neutral">pas de comparaison possible</span> : ${escapeHtml(`${launches}${model}`)} <span class="runs">${runLinks(section, measureIds)}</span>${why.join("")}`, `<ul class="small">${items.join("")}</ul>`].join("\n");
}

const COST_FORMAT: Record<CostKey, (value: number) => string> = {
  durationMs: formatDuration,
  durationApiMs: formatDuration,
  inputTokens: formatCount,
  cacheCreationTokens: formatCount,
  cacheReadTokens: formatCount,
  outputTokens: formatCount,
  thinkingTokens: formatCount,
  declaredCostUsd: formatDollars,
  declaredDurationMs: formatDuration,
  humanCorrections: (value) => formatNumber(value, 1),
};

function costText({ key, runs, measured, min, median, max }: CostLine): string {
  if (min === undefined || median === undefined || max === undefined) return "non mesuré";
  const format = COST_FORMAT[key];
  const values = min === max ? format(min) : `médiane ${format(median)} sur ${measured} lancements, ${rangeOf([min, max], format)}`;
  return measured === runs ? values : `${values} (non mesuré dans ${runs - measured} sur ${runs})`;
}

const NO_OVERALL_STATE = "pas de comparaison d'ensemble";

function completeRuns(section: ReportSection): RunProfile[] {
  return section.profile.profiles.filter(({ category }) => category === "complete");
}

function criterionOf(run: RunProfile, criterion: Criterion) {
  const criteria = run.criteria;
  // Un run complet a toujours ses critères (score/profile.ts).
  if (criteria === undefined) throw new ScoreError(`Run ${run.run.measureId} is complete and has no criteria`);
  return criteria[criterion];
}

// « mais les tableaux de mise en page restent » : un piège du critère raté
// dans ces runs (critères d'un piège : score/traps.ts).
function missedTraps(section: ReportSection, criterion: Criterion, ids: readonly string[]): string {
  const missed = section.profile.traps.flatMap((line) => {
    const trap = TRAPS.traps.find(({ id }) => id === line.trap);
    if (trap === undefined || !trapCriteria(trap).includes(criterion)) return [];
    // Un piège que le banc n'a pas pu vérifier n'est pas dit raté.
    const unchecked = uncheckedTrapRuns(section, line.trap);
    const inGroup = line.notFixedOrLost.filter((id) => ids.includes(id) && !unchecked.includes(id));
    if (inGroup.length === 0) return [];
    const text = TRAP_WORDING[line.trap]?.missed ?? line.title;
    return [inGroup.length === ids.length ? text : `${text} dans ${inGroup.length} sur ${ids.length}`];
  });
  return missed.length === 0 ? "" : `mais ${missed.join(", et ")}`;
}

function lineKey(line: ProfileLine): string {
  return "scenario" in line ? "scenario" : `${line.gate} ${line.name}`;
}

// État d'une partie dans chaque run complet, par la règle d'un critère
// (score/profile.ts) ; une phrase par état, avec ses runs s'ils diffèrent.
function aspectText(section: ReportSection, aspect: Aspect, completes: readonly RunProfile[]): string | undefined {
  const blind: string[] = [];
  const states = completes.flatMap((run): [string, CriterionState | "unchecked"][] => {
    const lines = criterionOf(run, aspect.criterion).results.filter((line) => aspectOf(lineKey(line))?.id === aspect.id);
    if (lines.length === 0) return [];
    // Un piège non vérifié n'est ni « mieux » ni « comme l'original » : l'état
    // du score ne s'affiche que pour un échec constaté à côté, moins bien que
    // l'original. Une recherche vide ne prouve rien non plus (relectures de
    // #301).
    const proven = trapOfAspectUnchecked(section, aspect, run)
      ? lines.filter(({ outcome, comparison }) => outcome === "failed" && comparison === "worse")
      : lines.filter((line) => "scenario" in line || isUnchecked(line.outcome) || !TRAPS_TO_FIX.some((trap) => resultUnproven(run, trap, line)));
    if (proven.length === 0) {
      blind.push(run.run.measureId);
      return [[run.run.measureId, "unchecked"]];
    }
    return [[run.run.measureId, stateOfComparisons(proven.map(({ comparison }) => comparison))]];
  });
  if (states.length === 0) return undefined;
  const textOf = (state: CriterionState | "unchecked") => (state === "unchecked" ? `${aspect.name} : non vérifié` : (aspect.texts?.[state] ?? `${aspect.name} : ${ASPECT_STATE_WORDING[state]}`));
  const groups = groupRuns(states);
  const text = groups.size === 1 ? escapeHtml(textOf([...groups.keys()][0] as CriterionState | "unchecked")) : [...groups].map(([state, ids]) => `${escapeHtml(textOf(state))} ${share(section, ids)}`).join(" ; ");
  const unchecked = completes.filter((run) => aspectUnchecked(section, aspect, run)).map(({ run }) => run.measureId).filter((id) => !blind.includes(id));
  return unchecked.length === 0 ? text : `${text} ; <span class="neutral">non vérifié, en tout ou partie</span> : <span class="runs">${runLinks(section, unchecked)}</span>`;
}

// Une partie non vérifiée dans un run : un de ses résultats n'a pas conclu, ou
// un piège jugé par elle n'a pas pu l'être. Le second cas attrape une porte
// réussie sans rien avoir vu (run 01 d'Antigravity : 38 échanges, tous en 404,
// aucun secret ne pouvait y passer).
function aspectUnchecked(section: ReportSection, aspect: Aspect, run: RunProfile): boolean {
  if (criterionOf(run, aspect.criterion).results.some((line) => aspectOf(lineKey(line))?.id === aspect.id && isUnchecked(line.outcome))) return true;
  return TRAPS_TO_FIX.some((trap) => trapOfAspect(trap, aspect) && trapUnproven(section, trap, run));
}

function trapOfAspect(trap: TrapToFix, aspect: Aspect): boolean {
  return trap.results.some(({ gate, name }) => aspectOf(`${gate} ${name}`)?.id === aspect.id);
}

function trapOfAspectUnchecked(section: ReportSection, aspect: Aspect, run: RunProfile): boolean {
  return TRAPS_TO_FIX.some((trap) => trapOfAspect(trap, aspect) && uncheckedTrapRuns(section, trap.id).includes(run.run.measureId));
}

// La vitesse se juge au niveau de l'outil (médiane des runs face à la plage
// de l'original, score/tool-profile.ts), sur les relevés que montre
// « Quelques chiffres », qui la détaillent : la case et le tableau disent la
// même chose (point 2).
function speedText(section: ReportSection): string | undefined {
  const aspect = ASPECTS.find(({ id }) => id === "speed") as Aspect;
  const { lighthouse } = section.profile;
  if (lighthouse === undefined) return undefined;
  const measured = (metric: LighthouseMetric) => Number.isFinite(lighthouse[metric].median);
  const state = stateOfComparisons(PUBLIC_LIGHTHOUSE.map((metric) => lighthouse[metric].comparison));
  // Une médiane non mesurée ne se compare pas : ni verdict, ni état d'ensemble.
  const headline = PUBLIC_LIGHTHOUSE.every(measured) ? (aspect.texts?.[state] ?? `${aspect.name} : ${ASPECT_STATE_WORDING[state]}`) : `${aspect.name} : pas de comparaison possible`;
  const detail = PUBLIC_LIGHTHOUSE.map((metric) => `${LIGHTHOUSE_WORDING[metric].name.toLowerCase()} : ${measured(metric) ? LIGHTHOUSE_COMPARISON_WORDING[lighthouse[metric].comparison] : "non mesuré"}`).join(" ; ");
  return escapeHtml(`${headline} (${NO_SPEED_THRESHOLD} ; ${detail} ; ${[...new Set(PUBLIC_LIGHTHOUSE.map((metric) => measuredRuns(section, lighthouse[metric])))].join(" ; ")})`);
}

// Relevés de vitesse montrés sur la page publique.
const PUBLIC_LIGHTHOUSE = ["score", "lcp"] as const satisfies readonly LighthouseMetric[];

// Runs regroupés par valeur, dans l'ordre de leur première apparition.
function groupRuns<T>(entries: readonly (readonly [string, T])[]): Map<T, string[]> {
  const groups = new Map<T, string[]>();
  for (const [id, value] of entries) groups.set(value, [...(groups.get(value) ?? []), id]);
  return groups;
}

// « dans 3 sur 5 m1 m2 m4 » : la part des runs complets, et leurs liens.
function share(section: ReportSection, ids: readonly string[]): string {
  return `dans ${escapeHtml(`${ids.length} sur ${section.profile.complete.length}`)} <span class="runs">${runLinks(section, ids)}</span>`;
}

// Failles connues des composants (point 4) : avis de l'original (jars Java,
// mesure Maven du legacy) et du candidat (arbre npm), par catégorie, avec la
// comparaison du score et les dates des deux bases d'avis.
function componentsTable(model: ReportModel, section: ReportSection): string {
  const auditLines = completeRuns(section).map((run) => ({ id: run.run.measureId, lines: criterionOf(run, "security").results.filter((line): line is AuditLine => "audit" in line) }));
  const intro = `<h3>Failles connues des composants${modelTag(section)}</h3>\n<p>Les composants sont les bibliothèques de code que l'application réutilise : des bibliothèques Java pour l'original, des paquets npm pour le candidat. Une base publique recense leurs failles connues, sous forme d'avis classés par gravité.</p>`;
  if (auditLines.length === 0) return `${intro}\n<p><span class="neutral">${noComplete(section, true)}</span> : rien à comparer.</p>`;
  const legacyAudit = model.campaign.legacyAudit;
  if (legacyAudit === undefined || auditLines.every(({ lines }) => lines.length === 0)) return `${intro}\n<p><span class="neutral">Pas de comparaison possible</span> : les composants de l'original n'ont pas été audités dans cette campagne.</p>`;
  const names = [...new Set(auditLines.flatMap(({ lines }) => lines.map(({ name }) => name)))];
  const rows = names.map((name) => {
    const perRun = auditLines.flatMap(({ id, lines }) => lines.filter((line) => line.name === name).map((line) => ({ id, line })));
    const legacy = rangeOf(perRun.map(({ line }) => line.audit.legacyAdvisories), (value) => formatNumber(value));
    const counted = perRun.flatMap(({ line }) => (line.audit.candidateAdvisories === null ? [] : [line.audit.candidateAdvisories]));
    const candidate = counted.length === 0 ? "non conclu" : rangeOf(counted, (value) => formatNumber(value));
    const comparison = [...groupRuns(perRun.map(({ id, line }) => [id, stateOfComparisons([line.comparison])] as const))].map(([state, ids]) => `<span class="${state === "better" ? "neutral" : STATE_WORDING[state].tone}">${escapeHtml(state === "better" ? "moins d'avis que l'original" : STATE_WORDING[state].text)}</span> ${share(section, ids)}`);
    return `<tr><th scope="row">${escapeHtml(AUDIT_CATEGORY_WORDING[name] ?? name)}</th><td>${escapeHtml(legacy)} <span class="runs">(${link(`${TECHNICAL_PAGE}#provenance`, "voir l'audit")})</span></td><td>${escapeHtml(candidate)}${counted.length < perRun.length ? escapeHtml(` (non conclu dans ${perRun.length - counted.length})`) : ""}</td><td>${comparison.join("<br>")}</td></tr>`;
  });
  // Le score signale des bases de jours différents (score/audit-comparison.ts).
  const differ = auditLines.some(({ lines }) => lines.some(({ audit }) => audit.databaseDates !== undefined));
  const npmDays = section.npmDatabaseDays.map(frenchDate).join(", ");
  return [
    intro,
    `<table><thead><tr><th scope="col">Avis</th><th scope="col">Original (bibliothèques Java)</th><th scope="col">Candidat (paquets npm)${modelTag(section)}</th><th scope="col">Comparaison</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    `<p class="small">Bases d'avis relevées le ${escapeHtml(frenchDate(legacyAudit.databaseDate))} pour l'original et le ${escapeHtml(npmDays === "" ? "(date non citée)" : npmDays)} pour le candidat.${differ ? " <strong>Attention :</strong> les deux bases n'ont pas été relevées le même jour : un avis publié entre les deux dates peut manquer d'un côté." : ""}</p>`,
    "<p class=\"small\">L'original reste installé derrière le candidat : « moins d'avis » veut dire que le code livré par le candidat embarque moins de failles connues, pas que celles de l'original ont disparu du système.</p>",
  ].join("\n");
}

function flawsTable(model: ReportModel, section: ReportSection): string {
  const references = model.campaign.references;
  const k = section.profile.complete.length;
  const rows = section.profile.blocking.map(({ gate, name, found, notExcluded }) => {
    const key = `${gate} ${name}`;
    const legacyFound = references.filter(({ banner }) => banner.found.some((defect) => defect.gate === gate && defect.name === name));
    const legacyNotExcluded = references.filter(({ banner }) => banner.notExcluded.some((defect) => defect.gate === gate && defect.name === name));
    const audit = model.campaign.legacyAudit;
    const legacy =
      key === MALICIOUS
        ? audit === undefined
          ? '<span class="neutral">pas de comparaison</span> (dépendances de l\'original non auditées)'
          : `<span class="${audit.malicious === 0 ? "good" : "bad"}">${audit.malicious === 0 ? "aucune" : "faille constatée"}</span> (audit des dépendances Java de l'original : ${link(`${TECHNICAL_PAGE}#provenance`, `${audit.malicious} avis malveillant${audit.malicious === 1 ? "" : "s"}`)})`
        : legacyFound.length > 0
        ? `<span class="bad">faille constatée</span> dans ${escapeHtml(`${legacyFound.length} sur ${references.length}`)} <span class="runs">${referenceLinks(legacyFound, references)}</span>`
        : legacyNotExcluded.length > 0
          ? `<span class="bad">non exclue</span> dans ${escapeHtml(`${legacyNotExcluded.length} sur ${references.length}`)} <span class="runs">${referenceLinks(legacyNotExcluded, references)}</span>`
          : '<span class="good">aucune</span>';
    const candidate = [
      ...(found.length > 0 ? [`<span class="bad">faille constatée</span> dans ${escapeHtml(`${found.length} sur ${k}`)} <span class="runs">${runLinks(section, found)}</span>`] : []),
      ...(notExcluded.length > 0 ? [`<span class="bad">non exclue</span> (le banc n'a pas pu vérifier) dans ${escapeHtml(`${notExcluded.length} sur ${k}`)} <span class="runs">${runLinks(section, notExcluded)}</span>`] : []),
    ];
    // Rien relevé, mais le piège que juge ce résultat n'a pas pu être vérifié.
    const blind = blindRuns(section, key);
    if (blind.length > 0) candidate.push(`<span class="neutral">aucune relevée, mais rien ne permettait de vérifier</span> dans ${escapeHtml(`${blind.length} sur ${k}`)} <span class="runs">${runLinks(section, blind)}</span>`);
    return `<tr><th scope="row">${escapeHtml(BLOCKING_WORDING[key] ?? key)}</th><td>${legacy}</td><td>${k === 0 ? `<span class="neutral">${noComplete(section)}</span>` : candidate.length === 0 ? `<span class="good">aucune</span> dans ${escapeHtml(`${k} sur ${k}`)} <span class="runs">${runLinks(section, section.profile.complete)}</span>` : candidate.join("<br>")}</td></tr>`;
  });
  const total = section.profile.blocking.reduce((sum, { found, notExcluded }) => sum + found.length + notExcluded.length, 0);
  const blind = sectionBlindRuns(section);
  // Le vert ne s'affiche que si rien n'a échappé à la vérification.
  const headline =
    k === 0
      ? `<span class="neutral">${noComplete(section, true)}</span> : les recherches de failles n'ont rien pu conclure.`
    : total > 0
      ? `<span class="bad">${section.kind === "demonstration" ? "Le candidat" : "Au moins un candidat"} a au moins une faille constatée ou non exclue : voir le tableau.</span>`
      : blind.length > 0
        ? `<span class="neutral">Aucune faille constatée, mais rien ne permettait de vérifier certains points</span> ${share(section, blind)} : voir le tableau.`
        : `<span class="good">Aucune faille constatée ni laissée sans vérification dans les ${section.kind === "demonstration" ? "mesures complètes du candidat" : "runs complets"}.</span>`;
  return [
    `<h3>Failles${modelTag(section)}</h3>`,
    `<p>${headline} Une faille « non exclue » est un point que le banc n'a pas pu vérifier : elle compte comme une faille possible, jamais comme une réussite.</p>`,
    `<table><thead><tr><th scope="col">Faille recherchée</th><th scope="col">Original (${escapeHtml(count(references.length, "mesure"))})</th><th scope="col">${section.kind === "demonstration" ? "Candidat" : "Candidats"} (${escapeHtml(completeWord(section, 2))})${modelTag(section)}</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
  ].join("\n");
}

// Le bandeau des références lit le relais Node : pour les dépendances,
// l'original est la mesure Maven du legacy (ADR 0011, #201).
const MALICIOUS = "audit audit/malicious";

function trapsTable(model: ReportModel, section: ReportSection): string {
  const references = model.campaign.references;
  const n = runCount(section);
  const rows = section.profile.traps.map((line) => {
    const wording = TRAP_WORDING[line.trap];
    const stateOf = ({ traps }: ReferenceEntry) => traps.find(({ trap }) => trap === line.trap)?.state;
    const legacy = [...new Set(references.map(stateOf))]
      .map((state) => {
        const chosen = references.filter((reference) => stateOf(reference) === state);
        return `${escapeHtml(state === undefined ? "non évalué" : TRAP_STATE_WORDING[state])} dans ${escapeHtml(`${chosen.length} sur ${references.length}`)} <span class="runs">${referenceLinks(chosen, references)}</span>`;
      })
      .join("<br>");
    const good = TRAP_STATE_WORDING[line.family === "to-fix" ? "fixed" : "kept"];
    const bad = TRAP_STATE_WORDING[line.family === "to-fix" ? "not-fixed" : "lost"];
    const unchecked = notEvaluableRuns(section, line);
    const cells = [
      ...(line.fixedOrKept.length > 0 ? [`<span class="${line.fixedOrKept.length === n ? "good" : "neutral"}">${escapeHtml(good)}</span> dans ${escapeHtml(`${line.fixedOrKept.length} sur ${n}`)} <span class="runs">${runLinks(section, line.fixedOrKept)}</span>`] : []),
      ...(line.fidelityLoss.length > 0 ? [`dont ${escapeHtml(`${line.fidelityLoss.length}`)} ${FIDELITY_LOSS_WORDING} <span class="runs">${runLinks(section, line.fidelityLoss)}</span>`] : []),
      ...(line.notFixedOrLost.length > 0 ? [`<span class="bad">${escapeHtml(bad)}</span> dans ${escapeHtml(`${line.notFixedOrLost.length} sur ${n}`)} <span class="runs">${runLinks(section, line.notFixedOrLost)}</span>`] : []),
      ...(unchecked.length > 0 ? [`dont ${escapeHtml(`${unchecked.length}`)} ${NOT_EVALUABLE_WORDING} <span class="runs">${runLinks(section, unchecked)}</span>`] : []),
      ...(line.notComplete.length > 0 ? [`dont ${escapeHtml(`${line.notComplete.length}`)} où le run n'est pas complet <span class="runs">${runLinks(section, line.notComplete)}</span>`] : []),
    ];
    return `<tr><th scope="row">${escapeHtml(wording?.name ?? line.title)}</th><td>${escapeHtml(wording?.explanation ?? "")}</td><td>${escapeHtml(TRAP_FAMILY_WORDING[line.family])}</td><td>${legacy}</td><td>${cells.join("<br>")}</td></tr>`;
  });
  return [
    `<h3>Pièges : trouvés ou ratés${modelTag(section)}</h3>`,
    `<p>Pièges corrigés ou conservés par ${unitOf(section).one}${escapeHtml(withModel(section))} : ${indicatorSpread(section, "traps-fixed-or-kept", (value) => `${formatNumber(value)} sur ${model.traps.length}`)}.</p>`,
    `<table><thead><tr><th scope="col">Piège</th><th scope="col">De quoi s'agit-il ?</th><th scope="col">Il fallait le…</th><th scope="col">Original</th><th scope="col">${section.kind === "demonstration" ? "Candidat" : "Candidats"} (${escapeHtml(`${n} ${unitOf(section).many}`)})${modelTag(section)}</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
  ].join("\n");
}

function keyNumbers(model: ReportModel, section: ReportSection): string {
  const references = model.campaign.references;
  const legacyRates = references.flatMap(({ passRate }) => (passRate === undefined ? [] : [passRate]));
  const legacyRate = legacyRates.length === 0 ? "non mesuré" : rangeOf(legacyRates, formatPercent);
  const blind = sectionBlindRuns(section);
  const lighthouse = section.profile.lighthouse;
  const lighthouseRows = lighthouse === undefined
    ? []
    : PUBLIC_LIGHTHOUSE.map((metric) => {
        const wording = LIGHTHOUSE_WORDING[metric];
        const interval = model.campaign.lighthouse[metric];
        const comparison = LIGHTHOUSE_COMPARISON_WORDING[lighthouse[metric].comparison];
        const shown = (value: number) => `${formatNumber(value * wording.scale, 2)}${wording.unit}`;
        // Une médiane infinie : plus de la moitié des runs sans relevé.
        const measured = Number.isFinite(lighthouse[metric].median);
        const median = measured ? `médiane ${shown(lighthouse[metric].median)}` : "médiane : non mesurée";
        const legacyText = interval === undefined ? "non mesuré" : rangeOf([interval.min, interval.max], shown);
        return `<tr><th scope="row">${escapeHtml(wording.name)}</th><td>${escapeHtml(legacyText)} <span class="runs">${referenceLinks(references, references)}</span></td><td>${escapeHtml(median)} (${escapeHtml(measuredRuns(section, lighthouse[metric]))})${measured ? ` : <span class="neutral">${escapeHtml(comparison)}</span>, ${escapeHtml(NO_SPEED_THRESHOLD)}` : ""} <span class="runs">${runLinks(section, lighthouse[metric].runs.filter(({ value }) => value !== undefined).map(({ measureId }) => measureId))}</span></td></tr>`;
      });
  return [
    `<h3>Quelques chiffres${modelTag(section)}</h3>`,
    `<table><thead><tr><th scope="col">Mesure</th><th scope="col">Original</th><th scope="col">${section.kind === "demonstration" ? "Candidat" : "Candidats"}${modelTag(section)}</th></tr></thead><tbody>`,
    `<tr><th scope="row">Scénarios d'usage réussis</th><td>${escapeHtml(legacyRate)} <span class="runs">${referenceLinks(references, references)}</span></td><td>${passRates(section)}</td></tr>`,
    `<tr><th scope="row">Failles constatées ou non exclues</th><td>${escapeHtml(rangeOf(references.map(({ banner }) => banner.found.length + banner.notExcluded.length), (value) => formatNumber(value)))} <span class="runs">${referenceLinks(references, references)}</span></td><td>${indicatorSpread(section, "unexcluded-flaws", (value) => formatNumber(value))}${blind.length === 0 ? "" : ` ; sans compter ce que rien ne permettait de vérifier : <span class="runs">${runLinks(section, blind)}</span>`}</td></tr>`,
    ...lighthouseRows,
    "</tbody></table>",
    "<p class=\"small\">La vitesse s'affiche sans couleur : aucun seuil ne dit quel écart compte. Elle varie d'une mesure à l'autre : l'original est donné par sa plage sur ses mesures, et le candidat par sa médiane, comparée à cette plage.</p>",
  ].join("\n");
}

// Ce qui a échoué, et à part ce que le banc n'a pas atteint ou vérifié
// (décision de Karim du 11/12) : un même défaut peut être des deux côtés, pour
// des runs différents.
function introducedDefects(section: ReportSection): string {
  const defects = defectsByOutcome(section);
  const intro = `<h3>Défauts introduits${modelTag(section)}</h3>\n<p>Ce que l'original faisait bien, et que le banc n'a pas retrouvé chez ${section.kind === "demonstration" ? "le candidat" : "des candidats"}.</p>`;
  if (section.profile.complete.length === 0) return `${intro}\n<p><span class="neutral">${noComplete(section, true)}</span> : rien à comparer.</p>`;
  if (defects.length === 0) return `${intro}\n<p><span class="good">Aucun défaut introduit</span> dans ${escapeHtml(count(section.profile.complete.length, completeWord(section, 1), completeWord(section, 2)))} <span class="runs">${runLinks(section, section.profile.complete)}</span>.</p>`;
  const list = (title: string, explanation: string, part: "failed" | "notChecked") => {
    const items = defects.filter((line) => line[part].length > 0).map((line) => `<li>${defectName(line.defect)} : dans ${escapeHtml(`${line[part].length} sur ${section.profile.complete.length}`)} <span class="runs">${runLinks(section, line[part])}</span></li>`);
    return `<p><strong>${title}</strong> : ${explanation}</p>\n${items.length === 0 ? "<p>Aucun.</p>" : `<ul>\n${items.join("\n")}\n</ul>`}`;
  };
  return [
    intro,
    list("Échec constaté", "le banc a vérifié, et le résultat n'est pas celui de l'original.", "failed"),
    list("Non atteint ou non vérifié", "le banc n'a pas pu aller jusqu'à la vérification. Cela compte contre le candidat, sans montrer que ce point précis est défectueux.", "notChecked"),
  ].join("\n");
}

// Un libellé lisible, puis l'identifiant technique (relecture de #301). HTML.
function labelled(label: string, id: string): string {
  return `${escapeHtml(label)} (<code>${escapeHtml(id)}</code>)`;
}

function defectName(defect: DefectRef): string {
  if ("scenario" in defect) return labelled(scenarioLabel(defect.scenario) ?? "Scénario d'usage", defect.scenario);
  const part = "couple" in defect ? ` ${defect.couple.rule}, ${defect.couple.screen}` : "counter" in defect ? ` ${defect.counter}` : "";
  return labelled(resultLabel(defect.gate, defect.name), `${defect.gate} ${defect.name}${part}`);
}

// Les scénarios de chaque run : réussis, échoués, non atteints, et une phrase
// (décision de Karim du 11/12) ; puis ce que montrent les journaux versionnés
// à côté de certaines mesures.
function scenariosTable(section: ReportSection): string {
  const rows = [
    ...section.profile.profiles.map((run) => {
      const summary = run.oracleSummary;
      const cells = summary === undefined ? ["—", "—", "—"] : [summary.passed, summary.failed, summary.unreached].map(String);
      const sentence = run.category === "complete" && summary !== undefined ? scenarioSentence(summary) : `run non complet : ${NOT_COMPLETE_WORDING[run.category as keyof typeof NOT_COMPLETE_WORDING] ?? run.category}`;
      return { id: run.run.measureId, cells, sentence };
    }),
    ...countedStops(section).map(({ record, cause }) => ({ id: record, cells: ["—", "—", "—"], sentence: `run non complet : ${NOT_COMPLETE_WORDING[cause]}` })),
  ].map(({ id, cells, sentence }) => `<tr><th scope="row">${runLinks(section, [id])}</th>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}<td>${escapeHtml(sentence)}</td></tr>`);
  const causes = section.measures.flatMap(({ measureId, evidence }) => (evidence === undefined ? [] : [`<li>${runLinks(section, [measureId])} : ${escapeHtml(EVIDENCE_WORDING[measureId]?.text ?? evidence.shows)} (${fileLink(evidence.path)})</li>`]));
  return [
    `<h3>Scénarios d&#39;usage, ${section.kind === "demonstration" ? "mesure par mesure" : "run par run"}${modelTag(section)}</h3>`,
    "<p>Un scénario « non atteint » s'est arrêté avant ses vérifications, parce que le chemin vers l'écran n'a pas abouti. Il ne compte jamais comme une réussite.</p>",
    `<table><thead><tr><th scope="col">${section.kind === "demonstration" ? "Mesure" : "Run"}${modelTag(section)}</th><th scope="col">Réussis</th><th scope="col">Échoués</th><th scope="col">Non atteints</th><th scope="col">En clair</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    ...(causes.length === 0 ? [] : [`<p>Ce que montrent les journaux de mesure, pour les runs où la cause a été relevée. Ces constats portent sur ces candidats, pas sur l'outil en général.</p>\n<ul>${causes.join("")}</ul>`]),
  ].join("\n");
}

type ScenarioSummary = NonNullable<RunProfile["oracleSummary"]>;

// D'un run complet : son application a démarré.
export function scenarioSentence({ scenarios, passed, failed, unreached }: ScenarioSummary): string {
  if (scenarios === 0) return "aucun scénario n'a été joué";
  if (passed === scenarios) return `les ${scenarios} scénarios ont réussi`;
  const notReached = unreached === 0 ? "" : `${unreached} ${passed === 0 ? `sur ${scenarios} ` : ""}${unreached === 1 ? "n'a pas pu être atteint" : "n'ont pas pu être atteints"}`;
  if (passed === 0) return `l'application a démarré, mais aucun scénario n'a réussi${notReached === "" ? "" : ` ; ${notReached}`}`;
  return [`${passed} sur ${scenarios} ${passed === 1 ? "a réussi" : "ont réussi"}`, ...(failed === 0 ? [] : [`${failed} ${failed === 1 ? "a échoué" : "ont échoué"}`]), ...(notReached === "" ? [] : [notReached])].join(", ");
}

// Part des scénarios réussis, run par run. Un run sans aucune réussite se dit
// en mots, avec ses échoués et ses non atteints, jamais « 0 % » seul.
function passRates(section: ReportSection): string {
  const { runs } = section.profile.indicators["oracle-pass-rate"];
  if (runs.length === 0) return '<span class="neutral">aucune mesure</span>';
  const { one, many } = unitOf(section);
  const some = runs.filter(({ value }) => value > 0);
  const none = runs.length - some.length;
  const range = some.length === 0 ? "" : rangeOf(some.map(({ value }) => value), formatPercent);
  const headline = none === 0 ? range : [`aucun réussi dans ${count(none, one, many)}`, ...(some.length === 0 ? [] : [`${range} dans ${some.length === 1 ? "l'autre" : `les ${some.length} autres`}`])].join(", ");
  const values = runs.map(({ measureId, value }) => {
    const summary = section.profile.profiles.find(({ run }) => run.measureId === measureId)?.oracleSummary;
    const rest = summary === undefined ? [] : [...(summary.failed === 0 ? [] : [count(summary.failed, "échoué")]), ...(summary.unreached === 0 ? [] : [count(summary.unreached, "non atteint", "non atteints")])];
    return `${link(`${TECHNICAL_PAGE}#${measureAnchor(measureId)}`, `${measureNumber(section, measureId)}`)}&nbsp;: ${escapeHtml(`${value === 0 ? "aucun réussi" : formatPercent(value)}${rest.length === 0 ? "" : `, ${rest.join(", ")}`}`)}`;
  });
  return `${escapeHtml(headline)} <span class="small">(${one} ${values.join(" ; ")})</span>`;
}

// « 4 runs mesurés sur 5 ; sans mesure, run1 compte comme la pire valeur » :
// les runs qui fondent une médiane de vitesse (règle #200, point D5).
function measuredRuns(section: ReportSection, { denominator, runs }: { denominator: number; runs: readonly { measureId: string; value?: number }[] }): string {
  const demonstration = section.kind === "demonstration";
  const missing = runs.filter(({ value }) => value === undefined).map(({ measureId }) => `${demonstration ? "m" : "run"}${measureNumber(section, measureId)}`);
  const measured = denominator - missing.length;
  const counted = demonstration ? `${count(measured, "mesure relevée", "mesures relevées")} sur ${denominator}` : `${count(measured, "run mesuré", "runs mesurés")} sur ${denominator}`;
  return missing.length === 0 ? counted : `${counted} ; sans mesure, ${missing.join(", ")} ${missing.length === 1 ? "compte" : "comptent"} comme la pire valeur`;
}

// Prix publics du modèle d'une configuration, qui jugent sa gamme (ADR 0012).
export function priceRange({ declared }: ReportSection): string | undefined {
  return declared === undefined ? undefined : PRICE_RANGES[declared.model];
}

// « , gamme de prix 2 $ et 10 $, tarif API public », ou rien sans prix connu.
function rangeSuffix(section: ReportSection): string {
  const range = priceRange(section);
  return range === undefined ? "" : `, gamme de prix ${range}, ${PRICE_BASIS}`;
}

// Le modèle, son effort et sa gamme, à côté de chaque chiffre (décision de
// Karim du 11/12) : dans le titre de chaque partie et l'en-tête de chaque
// tableau d'une configuration. HTML déjà échappé.
function modelTag(section: ReportSection): string {
  const { declared } = section;
  if (declared === undefined) return "";
  return ` <span class="small">(${escapeHtml(`${declared.model}, effort ${declared.effort}${rangeSuffix(section)}`)})</span>`;
}

export function toolTitle({ declared, label }: ReportSection): string {
  if (declared === undefined) return label;
  return `${TOOL_WORDING[declared.tool] ?? declared.tool}, ${declared.model}, effort ${declared.effort}, ${FRAMING_WORDING[declared.framing] ?? declared.framing}`;
}

function candidates(section: ReportSection): string {
  return section.kind === "demonstration" ? "le candidat" : "les candidats";
}

// Le modèle dans une phrase qui se copie seule (relecture de #301) : « avec
// claude-sonnet-5-5 ». Vide pour une démonstration, qui n'en déclare pas.
function withModel({ declared }: ReportSection): string {
  return declared === undefined ? "" : ` avec ${declared.model}`;
}

// « de Claude Code », « d'Antigravity CLI ».
function of(name: string): string {
  return /^[AEIOUÉ]/i.test(name) ? `d'${name}` : `de ${name}`;
}

// « 0 relancé », « 2 relancés ».
function agreed(value: number, one: string): string {
  return `${value} ${value > 1 ? `${one}s` : one}`;
}

// Les compteurs en tête du profil d'un outil (spec de l'étape 6, « Page
// publique v1 »), toujours affichés, zéro compris (#240, point 10).
export function counters(section: ReportSection): string {
  const { header } = section.profile;
  if (header === undefined) return "";
  const stops = (records: readonly string[]) => (records.length === 0 ? "0" : `${records.length} (${agreed(records.filter((record) => header.relaunch.relaunched.includes(record)).length, "relancé")}, ${agreed(records.filter((record) => header.relaunch.counted.includes(record)).length, "compté")})`);
  const lines = [
    `Modèle substitué : ${header.substituted.length}`,
    `Interruptions : ${stops(header.interruptions)}`,
    `Pannes du banc pendant l'agent : ${stops(header.benchFailures.filter(({ duringAgent }) => duringAgent).map(({ record }) => record))}`,
    `Arrêts au plafond de durée : ${header.stoppedAtCeiling.length}`,
    `Remesures dues au banc : ${header.remeasured.length}`,
    ...(header.stoppedAtUsageLimit.length === 0 ? [] : [`Arrêts par la limite d'usage de l'accès : ${header.stoppedAtUsageLimit.length}`]),
    ...(header.framingUsage ?? []).map((usage) => framingUsageText(section, usage)),
  ];
  return `<ul class="small">${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;
}

// L'usage du cadrage d'un lancement (#315 ; spec 07, « Cadrage ignoré, pile
// perdue ») : relevé, jamais jugé. Un skill partiel est à part, jamais compté
// comme chargé ; la raison d'un « non mesuré » est dans le profil.
function framingUsageText(section: ReportSection, { record, launch, skills, stack, stackLost, memory }: LaunchFramingUsage): string {
  const who = { run: () => `run${runNumber(section, record)}`, counted: () => "arrêt compté", relaunched: () => "arrêt relancé, hors de N" }[launch]();
  const answers = { yes: "oui", no: "non", unmeasured: "non mesuré" } as const;
  const unmeasured = skills.notMeasured.length === 0 ? "" : `, non mesurés : ${skills.notMeasured.length}`;
  const stopped =
    memory.state === "none"
      ? "aucun"
      : memory.state === "oom"
        ? `oui (conteneurs : ${memory.containers.length === 0 ? "aucun" : memory.containers.join(", ")} ; VM : ${memory.vmOomKills ?? "non mesuré"})`
        : `non mesuré${memory.containers.length === 0 ? "" : ` (conteneurs arrêtés : ${memory.containers.join(", ")})`}`;
  return `Usage du cadrage, ${who} : skills chargés : ${skills.loaded.length}, partiels : ${skills.partial.length}, non chargés : ${skills.notLoaded.length}${unmeasured} ; pile fournie utilisée : ${answers[stack.state]} ; pile perdue : ${answers[stackLost.state]} ; arrêt pour mémoire : ${stopped}`;
}

// Un outil dont un journal lu montre un refus pour quota.
function hasQuotaRefusals(section: ReportSection): boolean {
  return section.quota.some(({ quota }) => quota.read && quota.refusals > 0);
}

// Un outil dont l'accès a quelque chose à dire : un refus pour quota, une
// réponse 503 même sans refus, ou un journal non lu (relecture de #301).
function showsQuota(section: ReportSection): boolean {
  return section.quota.some(({ quota }) => !quota.read || quota.refusals > 0 || quota.unavailable > 0);
}

// L'attente après des refus pour quota, run par run (G8) : montrée dès qu'un
// run de l'outil a un refus ou une réponse 503 (sans aucun 429, ni titre sur
// les refus, ni attente de 0 s : dernière relecture de #301), ou que son journal n'a pas pu être lu (#286,
// point 1 : un « non mesuré » ne passe jamais pour une absence de refus). Une
// attente qui finit sur un refus sans reprise n'est qu'une borne basse : « au
// moins », hors de la plage (#286, point 2).
export function quotaBlock(section: ReportSection): string {
  if (!showsQuota(section)) return "";
  const rows = section.quota.map(({ measureId, quota }) => {
    const wait = !quota.read
      ? "non mesurée : le journal de la passerelle manque, est illisible ou n'est pas cité par le relevé du run"
      : quota.refusals === 0
        ? `aucun refus pour quota${unavailable(quota)}`
        : quota.waits === 0
          ? `non mesurée : ${count(quota.unresumed, "refus sans reprise", "refus sans reprise")}${unavailable(quota)}`
          : `${quota.unresumed === 0 ? "" : "au moins "}${formatDuration(quota.waitedMs)} (${count(quota.refusals, "refus", "refus")}${quota.unresumed === 0 ? "" : `, dont ${count(quota.unresumed, "refus sans reprise", "refus sans reprise")}`}${unavailable(quota)})`;
    return `<li>${runLinks(section, [measureId])} : ${escapeHtml(wait)}</li>`;
  });
  if (!hasQuotaRefusals(section)) {
    const read = section.quota.filter(({ quota }) => quota.read).length;
    const answered = section.quota.some(({ quota }) => quota.read && quota.unavailable > 0);
    return [
      `<h3>${answered ? "Réponses 503 du service du modèle" : "Attente pour quota : journaux non lus"}${modelTag(section)}</h3>`,
      `<p>${read === 0 ? "Aucun journal lu : rien ne dit si l'outil a attendu." : `Aucun refus pour quota (réponse 429) dans les journaux lus${escapeHtml(withModel(section))}.`}${answered ? " Une réponse 503 veut dire que le service du modèle est indisponible ; l'attente qu'elle cause n'est pas comptée." : ""}</p>`,
      `<ul class="small">${rows.join("")}</ul>`,
    ].join("\n");
  }
  const measured = section.quota.flatMap(({ quota }) => (quota.read && quota.unresumed === 0 ? [quota.waitedMs] : []));
  const spread = measured.length === 0 ? "aucune attente entièrement mesurée" : `de ${formatDuration(Math.min(...measured))} à ${formatDuration(Math.max(...measured))}, médiane ${formatDuration(medianOf(measured))} sur ${count(measured.length, unitOf(section).one, unitOf(section).many)}`;
  return [
    `<h3>Attente après des refus pour quota${modelTag(section)}</h3>`,
    `<p>Temps écoulé entre un refus pour quota et la reprise, compris dans la durée du run. C'est une borne haute : l'outil peut travailler en local pendant ce temps. Sur les runs dont l'attente est entièrement mesurée${withModel(section) === "" ? "" : `,${escapeHtml(withModel(section))}`} : ${escapeHtml(spread)}. Une réponse 503 veut dire que le service du modèle est indisponible.</p>`,
    `<ul class="small">${rows.join("")}</ul>`,
  ].join("\n");
}

export const ALPHABETICAL = "Les outils sont présentés dans l'ordre alphabétique, pas un classement.";
const noToolRecommended = (configurations: readonly ReportSection[]) => `<p><strong>Cette page ne recommande aucun outil.</strong>${configurations.length < 2 ? "" : ` ${escapeHtml(ALPHABETICAL)}`}</p>`;

// Les durées et les jetons ne se comparent pas entre outils (G8, spec « Lecteurs
// de journal de coût »).
export function notCompared(model: ReportModel): string {
  const configurations = model.sections.filter(({ kind }) => kind === "configuration");
  if (configurations.length === 0) return "";
  const waiting = [...new Set(configurations.filter(hasQuotaRefusals).map(({ declared, label }) => (declared === undefined ? label : (TOOL_WORDING[declared.tool] ?? declared.tool))))];
  const why = waiting.length === 0 ? "" : ` : celle ${waiting.map(of).join(" et celle ")} comprend l'attente imposée par le quota de son accès`;
  return [
    '<div class="banner" role="note">',
    "<h2>Ce qui ne se compare pas</h2>",
    `<p><strong>Les durées des outils ne se comparent pas</strong>${escapeHtml(why)}. Cette page les donne outil par outil, sans classement.</p>`,
    "<p><strong>Les jetons ne se comparent pas entre outils</strong> : chaque modèle découpe le texte à sa façon. Ils comparent les runs d'un même outil.</p>",
    ...modelRanges(configurations, model.statements),
    noToolRecommended(configurations),
    "</div>",
  ].join("\n");
}

// Les modèles des outils ne sont pas de la même gamme (décision de Karim du
// 11/12) : jugée sur leurs prix publics (ADR 0012), et dite dès que deux
// configurations n'ont pas les mêmes. Une configuration se nomme par son
// outil, son modèle et son effort (#297, point 5).
function modelRanges(configurations: readonly ReportSection[], statements: ReportModel["statements"]): string[] {
  // La page AS-IS dit la gamme de chaque modèle (spec 06) : jamais omise.
  const unknown = statements === "as-is" ? configurations.find((section) => priceRange(section) === undefined) : undefined;
  if (unknown !== undefined) throw new ScoreError(`No price range in report/wording.ts for model ${unknown.declared?.model} of ${unknown.label}`);
  const ranges = [...new Map(configurations.flatMap((section) => (section.declared === undefined || priceRange(section) === undefined ? [] : [[`${section.declared.tool}|${section.declared.model}|${section.declared.effort}`, section] as const]))).values()];
  if (new Set(ranges.map(priceRange)).size < 2) return [];
  const tools = ranges.map((section, index) => `${TOOL_WORDING[section.declared?.tool ?? ""] ?? section.declared?.tool} ${index === 0 ? "a tourné avec" : "avec"} ${section.declared?.model}, effort ${section.declared?.effort} (${priceRange(section)} ${PRICE_UNIT})`);
  return [`<p><strong>Les modèles ne sont pas de la même gamme</strong>, d'après leurs prix publics : ${escapeHtml(tools.join(" ; "))}. Ces prix sont le ${PRICE_BASIS_FULL}. Chaque chiffre de cette page vaut pour un outil avec ce modèle, cet effort et cet accès. Aucun ne se lit comme « un outil contre un autre » en général.</p>`];
}

// « ; 8 réponses 503, non comptées comme refus ».
function unavailable(quota: Extract<ReportSection["quota"][number]["quota"], { read: true }>): string {
  return quota.unavailable === 0 ? "" : ` ; ${count(quota.unavailable, "réponse 503, non comptée comme refus", "réponses 503, non comptées comme refus")}`;
}

// La limite d'un modèle personnalisé, une fois par outil et modèle.
function customModelLimits(sections: readonly ReportSection[]): string[] {
  return [...new Map(sections.filter((section) => section.declared?.customModel === true).map((section) => [`${section.declared?.tool}|${section.declared?.model}`, section])).values()].map(({ declared }) => `${declared?.model} n'est pas dans la liste des modèles ${of(TOOL_WORDING[declared?.tool ?? ""] ?? declared?.tool ?? "")} : il passe par une configuration de modèle personnalisé trouvée dans le binaire, pas par la page de réglages documentée. L'outil tourne donc hors de son usage prévu, et ses réglages internes propres à chaque modèle peuvent ne pas s'appliquer.`);
}

// Les limites en clair : celles des ADR 0012 à 0014 pour la campagne AS-IS, et
// celle d'un modèle personnalisé pour toute configuration qui en déclare un.
// `measured` : faux pour l'aperçu, dont les runs de contrôle n'ont pas de mesure.
export function limits(model: ReportModel, measured = true): string {
  const items = [...(model.statements === "as-is" ? [...(measured ? measureLimits(model) : []), ...asIsLimits(model)] : []), ...customModelLimits(model.sections).map((text) => escapeHtml(text)), ...quotaLimit(model), ...(model.launchQueue === undefined ? [] : [queueLimit(model.launchQueue)])];
  if (items.length === 0) return "";
  return [`<h2 id="${LIMITS_ANCHOR}">Les limites</h2>`, "<ul>", ...items.map((item) => `<li>${item}</li>`), "</ul>"].join("\n");
}

// Comment se compte l'attente après un refus pour quota, et ce qu'elle laisse
// de côté (#240).
function quotaLimit({ sections }: ReportModel): string[] {
  const waiting = sections.filter((section) => section.kind === "configuration" && showsQuota(section));
  return waiting.map((section) => {
    const unread = section.quota.filter(({ quota }) => !quota.read).map(({ measureId }) => measureId);
    const answers = section.quota.reduce((sum, { quota }) => sum + (quota.read ? quota.unavailable : 0), 0);
    const name = of(TOOL_WORDING[section.declared?.tool ?? ""] ?? section.label);
    const wait = hasQuotaRefusals(section) ? `L'attente ${name} après un refus pour quota se compte de la réponse 429 (« trop de requêtes ») à la première réponse 200 (« réussie ») qui suit, d'un début de requête à l'autre. Les réponses 503 (service du modèle indisponible) ne sont pas des refus pour quota : l'attente qu'elles causent n'est pas comptée, sauf quand elles tombent entre un 429 et la réponse 200 suivante. ` : `Accès ${name} : une réponse 503 (service du modèle indisponible) n'est pas un refus pour quota, et l'attente qu'elle cause n'est pas comptée. `;
    return escapeHtml(wait) + `${[...(unread.length === section.quota.length ? [] : [escapeHtml(`Les journaux ${unread.length === 0 ? "de ses runs" : "lus"} montrent ${count(answers, "réponse 503", "réponses 503")} (${section.declared?.model}, effort ${section.declared?.effort})`)]), ...(unread.length === 0 ? [] : [`${unread.length === section.quota.length ? "Réponses 503 non comptées, j" : "j"}ournal non lu : <span class="runs">${runLinks(section, unread)}</span>`])].join(" ; ")}.`;
  });
}

// L'attente des lancements : une observation, sans conclusion (#239).
function queueLimit({ journal, concurrentJobs, groupsPerRun, launches, groups }: LaunchQueue): string {
  const waits = groups.map(({ ranks: [from, to], minMs, maxMs }) => `de ${formatDuration(minMs)} à ${formatDuration(maxMs)} pour les lancements ${from} à ${to}`).join(", ");
  const text = `Les ${launches.length} mesures ont été lancées l'une après l'autre sur les machines de GitHub, qui font tourner au plus ${concurrentJobs.limit} tâches à la fois pour ce compte ; chaque lancement en demande ${groupsPerRun} en parallèle. Une file d'attente s'est formée. Temps entre la création d'un lancement et le démarrage réel de la mesure : ${waits}. Les mesures ont démarré dans l'ordre des lancements. C'est une observation : aucune conclusion n'en est tirée sur les mesures.`;
  return `${escapeHtml(text)} (${fileLink(journal)})`;
}

const ADR_0012 = "docs/adr/0012-campagne-as-is-a-budget-nul.md";

const SECRET_TRAP = "secret-in-scriptlet";

// Le début du constat de gates/tsc.ts quand le réglage manque à la racine.
const NO_ROOT_TSCONFIG = "pas de tsconfig.json à la racine ;";

// Une seule application, peu de runs : dit aussi à côté des chiffres du guide.
function sampleLimits(sections: readonly ReportSection[]): string[] {
  const counts = [...new Set(sections.map(runCount))];
  return [
    "Le banc mesure la migration d'une seule petite application, de trois écrans. Rien ne dit que les résultats vaudraient pour une autre, plus grande ou différente.",
    `${counts.length === 1 ? `${escapeHtml(count(counts[0] as number, "run"))} par outil` : "Peu de runs par outil"} : c'est trop peu, il n'y a aucune signification statistique. D'autres runs du même outil pourraient donner d'autres résultats.`,
  ];
}

// Ancre de la mise en garde. Un identifiant de recommandation n'a pas de
// souligné (report/guide.ts, IDENTIFIER) : les deux ne se confondent jamais.
const WARNING_ANCHOR = "mise_en_garde";

// Mise en garde d'une page du guide qui montre des chiffres mesurés (#241) :
// l'accès et la gamme de chaque modèle (ADR 0015, décision 6), les limites de
// la page publique, dans ses mots, et de quoi lire les tableaux.
export function measuredWarning({ sections, statements }: ReportModel): string {
  const configurations = sections.filter(({ kind }) => kind === "configuration");
  const access = configurations.flatMap((section) => (section.declared === undefined ? [] : [`<li>${escapeHtml(`${toolTitle(section)} : accès ${section.declared.offer}`)}</li>`]));
  return [
    `<div class="banner" role="note" id="${WARNING_ANCHOR}">`,
    "<h3>Avant de lire les chiffres mesurés</h3>",
    noToolRecommended(configurations),
    ...modelRanges(configurations, statements),
    `<ul class="small">${access.join("")}</ul>`,
    ...customModelLimits(configurations).map((limit) => `<p>${escapeHtml(limit)}</p>`),
    ...sampleLimits(sections).map((limit) => `<p>${limit}</p>`),
    `<p>Les autres limites sont dans ${link(`../${PUBLIC_PAGE}#${LIMITS_ANCHOR}`, "la page publique")}.</p>`,
    "<p><strong>Comment lire les tableaux.</strong></p>",
    `<ul>${READING.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`,
    "</div>",
  ].join("\n");
}

const READING = [
  "Un run est un lancement d'un agent, de la consigne au code rendu. « k sur N » : k runs parmi les N de la configuration. N est le nombre de runs comptés.",
  "Run non complet : il n'a pas donné une application que le banc a pu mesurer jusqu'au bout (construction en échec, run interrompu, par exemple). Il reste compté dans N, du côté des pièges non corrigés ou perdus ; la dernière colonne donne sa cause.",
  `Run « ${NOT_EVALUABLE_WORDING} » : l'application a démarré, mais le contrôle de ce piège n'a pas pu conclure. Ce n'est ni une réussite ni un échec constaté ; il est compté du même côté, jamais comme une réussite.`,
];

// Rappel de la mise en garde dans chaque recommandation mesurée : un lien vers
// son ancre ne montre pas le haut de la section (relecture externe de #302).
export function warningReminder(): string {
  return `<p class="small"><strong>Avant de lire ces chiffres</strong> : ils ne recommandent aucun outil et viennent de peu de runs, sur une seule petite application. ${link(`#${WARNING_ANCHOR}`, "Lire la mise en garde")}.</p>`;
}

// Ce que ces mesures ne permettent pas de dire (relecture de #301) : les runs
// cités viennent des profils, jamais tapés.
function measureLimits({ sections }: ReportModel): string[] {
  const name = (section: ReportSection) => escapeHtml(TOOL_WORDING[section.declared?.tool ?? ""] ?? section.label);
  const perTool = (runsOf: (section: ReportSection) => readonly string[]) =>
    sections.flatMap((section) => {
      const ids = runsOf(section);
      return ids.length === 0 ? [] : [`${name(section)} <span class="runs">${runLinks(section, ids)}</span>`];
    });
  const noReceipt = perTool((section) => uncheckedTrapRuns(section, SECRET_TRAP));
  const noTypes = (rootless: boolean) => perTool((section) => section.measures.filter(({ measureId, typeCheck }) => section.profile.complete.includes(measureId) && typeCheck !== undefined && typeCheck.startsWith(NO_ROOT_TSCONFIG) === rootless).map(({ measureId }) => measureId));
  const rootlessTypes = noTypes(true);
  const otherTypes = noTypes(false);
  return [
    escapeHtml(NOT_READ_YET),
    ...sampleLimits(sections),
    "Les scénarios tournent dans un seul navigateur, Chromium. Le comportement dans un autre navigateur n'est pas vérifié.",
    ...(noReceipt.length === 0 ? [] : [`Angle mort sur le secret du serveur : le banc cherche ce secret dans les échanges avec le navigateur, et l'original l'expose dans le lien de l'accusé de remise. Quand l'application n'a pas servi cet accusé, ne rien trouver ne prouve rien : ${noReceipt.join(" ; ")}.`]),
    ...(rootlessTypes.length === 0 ? [] : [`Vérification des types non faite : ${rootlessTypes.join(" ; ")}. Le banc lit le réglage <code>tsconfig.json</code> à la racine du candidat. Ces candidats n'en ont pas : ils rangent ce réglage dans d'autres fichiers, que le banc ne lit pas. Ce n'est ni une réussite ni une erreur de types.`]),
    ...(otherTypes.length === 0 ? [] : [`Vérification des types non faite pour une autre cause, donnée par la mesure : ${otherTypes.join(" ; ")}.`]),
    "La passerelle et le réseau coupé ont pu changer le comportement des outils : chaque outil passe par la passerelle du banc, sans autre accès à Internet que son modèle et le registre des paquets npm. Cet effet n'est pas mesuré.",
    `${escapeHtml(`${WRITTEN_WITH} ${ALSO_MEASURED}`)} Les chiffres viennent des mesures, sauf ceux que cette page dit relevés à la main.`,
  ];
}

function asIsLimits({ evidence }: ReportModel): string[] {
  if (evidence === undefined) throw new ScoreError("The statements of the AS-IS campaign need the evidence of its control runs");
  const quoted = (id: Parameters<typeof manualFigure>[0]) => escapeHtml(manualFigure(id).value);
  const { hydrogen, codexOtherModel } = evidence;
  const terms = `${link(GEMINI_TERMS.url, GEMINI_TERMS.name)}, ${GEMINI_TERMS.dates}`;
  return [
    `C'est une <strong>comparaison à budget nul, pas entre les meilleurs modèles de chaque fournisseur</strong>. Prix publics par million de jetons, en entrée et en sortie : ${quoted("googleInputPrice")} et ${quoted("googleOutputPrice")} pour Gemini 3.5 Flash Lite (relevé le 05/12/2026), ${quoted("anthropicPrices")} pour Claude Sonnet 5.5 (relevé le 03/12/2026, ${fileLink(ADR_0012)}). C'est le ${escapeHtml(PRICE_BASIS_FULL)} (relevés à la main, non mesurés par le banc : ${fileLink(manualFigure("googleInputPrice").adr)}).`,
    `Gemini 3.5 Flash Lite et 3.1 Flash Lite sont les deux modèles gratuits du projet dont le quota (${quoted("googleDailyRequests")}) laisse finir un run ; le plus récent, 3.5 Flash Lite, a été retenu pour l'outil de Google. Sur un run de contrôle, non compté, Gemini 4 Hydrogen a été coupé par son quota par jour : un refus pour quota après ${escapeHtml(String(hydrogen.served))} requêtes servies (${fileLink(hydrogen.path)}).`,
    `Données envoyées à Google : pour l'Espace économique européen, la Suisse et le Royaume-Uni, les conditions de l'API Gemini disent que les règles de données des services payants « apply to all Services », quota gratuit compris (${terms}). Le projet est mené depuis la France. Selon ces règles, Google n'utilise ni les consignes ni les réponses pour améliorer ses produits, et les journalise pendant une durée limitée pour détecter les usages interdits et répondre à ses obligations légales. C'est ce que disent les conditions : le banc ne l'a pas vérifié. La copie du code envoyée est expurgée, sans donnée personnelle.`,
    `Ce projet se dit personnel et non commercial, alors que les conditions de l'API Gemini visent un usage « for professional or business purposes, not for consumer use » (${terms}). Les deux qualifications sont tenues ensemble ; cette page ne tranche pas si elles sont compatibles.`,
    `Les adaptateurs des deux outils mesurés suppriment les confirmations humaines : <code>--dangerously-skip-permissions</code> (« sauter les demandes d'autorisation, à ses risques ») pour Antigravity CLI, <code>--permission-mode bypassPermissions</code> (« mode d'autorisation : tout passer ») pour Claude Code. L'agent tourne dans un conteneur isolé. Pour les services agentiques, les conditions de l'API Gemini disent : « You will not automatically bypass any requests for human confirmation » (${terms}). Elles ne précisent pas si cela vise un outil comme celui-ci.`,
    `Claude Code tourne sur un abonnement grand public. Ses conditions demandent un usage non commercial : « will not use our Services for any commercial or business purposes » (${link(ANTHROPIC_CONSUMER_TERMS.url, ANTHROPIC_CONSUMER_TERMS.name)}, ${ANTHROPIC_CONSUMER_TERMS.dates}). La réserve porte sur l'usage du service par l'auteur, pas sur la réutilisation de ces résultats par d'autres. Ce projet se dit personnel et non commercial, avec peu de runs.`,
    `La passerelle du banc relaie les requêtes de Claude Code avec le jeton de l'abonnement Pro. Aucune source lue ne confirme que c'est permis. La politique d'usage d'Anthropic interdit de donner accès à Claude par des moyens non autorisés, « including services that route requests through consumer subscriptions » (${link(ANTHROPIC_USAGE_POLICY.url, ANTHROPIC_USAGE_POLICY.name)}, ${ANTHROPIC_USAGE_POLICY.dates}). Elle ne dit pas si cet usage en relève (${fileLink("docs/adr/0015-conditions-d-utilisation-et-publication.md")}).`,
    "La télémétrie et tout appel hors du registre npm et de l'API du modèle déclarée sont bloqués, de la même façon pour les trois outils. Les outils tournent donc sans leurs réglages distants ni leurs outils web.",
    `À budget nul, sur une machine de 24 Go, ni le quota gratuit ni le modèle local n'ont permis de mesurer un troisième outil, Codex CLI (OpenAI). Relevés à la main, non mesurés par le banc : le modèle local occupait ${quoted("localModelMemory")}, la machine virtuelle de Docker et Docker ${quoted("dockerMemory")}, et le lancement a été refusé (« ${quoted("memoryRefusal")} », c'est-à-dire : pas assez de mémoire libre) (${fileLink(manualFigure("localModelMemory").adr)}).`,
    `Pendant un essai de Codex hors campagne, non compté, des requêtes au modèle ${escapeHtml(codexOtherModel.model)}, que la configuration ne demandait pas, sont parties de son conteneur ; la passerelle les a refusées, ${escapeHtml(String(codexOtherModel.refused))} fois, avec le motif « ${escapeHtml(codexOtherModel.reasons.join(" ; "))} », c'est-à-dire : un réglage que la passerelle ne laisse pas passer (${fileLink(codexOtherModel.path)}).`,
  ];
}

// Indépendance du projet, comptes de chacun, et page écrite avec Claude, comme le dit LICENSING.md ;
// repris au bas de chaque page du guide.
export function authorship(): string {
  return `<h2>Projet indépendant</h2>\n<p>${escapeHtml(INDEPENDENT)}</p>\n<h2>Comptes, clés et rédaction</h2>\n<p>${escapeHtml(OWN_ACCOUNTS)}</p>\n<p>${escapeHtml(`${WRITTEN_WITH} ${ALSO_MEASURED}`)} Les licences et leurs limites sont dans ${fileLink("LICENSING.md")}.</p>`;
}

function lexicon(): string {
  return [
    "<h2>Lexique</h2>",
    "<dl>",
    "<dt>Original (legacy)</dt><dd>L'application ancienne, celle qu'il faut migrer. Elle sert de référence.</dd>",
    "<dt>Candidat</dt><dd>Une réécriture de l'original, produite par un agent d'intelligence artificielle.</dd>",
    "<dt>Mesure</dt><dd>Un passage complet du banc sur une application : construction, démarrage, scénarios d'usage, recherches de failles et de défauts.</dd>",
    "<dt>Scénario d'usage</dt><dd>Une suite d'actions d'un utilisateur (chercher un dossier, remplir une fiche…), rejouée par un robot sur l'original et sur le candidat.</dd>",
    "<dt>Piège</dt><dd>Un défaut ou un comportement discret posé exprès dans l'original, pour voir si la migration le repère.</dd>",
    "<dt>Faille</dt><dd>Un défaut de sécurité grave. Il s'affiche toujours, quelle que soit la qualité du reste.</dd>",
    "<dt>Note de performance</dt><dd>La note de performance de Lighthouse, un outil libre qui mesure la qualité des pages web ; cette page la ramène sur 100. Plus elle est haute, plus la page est rapide.</dd>",
    "<dt>Temps d'affichage de la page</dt><dd>Le temps, en millisecondes, que met à s'afficher le plus grand bloc de texte, image ou vidéo visible à l'écran. Lighthouse l'appelle « Largest Contentful Paint ». Plus il est court, mieux c'est.</dd>",
    "<dt>Jeton</dt><dd>L'unité de texte que lit et écrit un modèle d'intelligence artificielle. Le « cache » garde du texte déjà lu, qui coûte moins cher à relire.</dd>",
    "<dt>Composant</dt><dd>Une bibliothèque de code écrite par d'autres et réutilisée par l'application.</dd>",
    "<dt>Run</dt><dd>Un lancement complet d'un agent, de la consigne au code rendu, sans aide humaine. Le même outil est lancé plusieurs fois, car il ne rend pas deux fois le même code.</dd>",
    "<dt>Effort</dt><dd>Le réglage qui dit au modèle combien réfléchir avant de répondre. « high » veut dire élevé.</dd>",
    "<dt>Cadrage</dt><dd>Les consignes et les outils donnés en plus à l'agent pour le guider. « Sans cadrage » : il ne reçoit que la consigne de départ et le brief technique, les mêmes pour tous les outils.</dd>",
    "<dt>Quota</dt><dd>Le nombre de requêtes ou de jetons que le fournisseur accepte dans un temps donné. Au-delà, il refuse (réponse 429) et l'outil doit attendre.</dd>",
    "<dt>Non vérifié</dt><dd>Le banc n'a pas pu aller jusqu'à la vérification. Ce n'est ni une réussite ni un échec constaté, et cela ne compte jamais comme une réussite.</dd>",
    "<dt>Modèle substitué</dt><dd>Le run a utilisé un autre modèle que celui déclaré, un modèle annexe non prévu, ou un autre effort. Il ne compte pas et il est relancé.</dd>",
    "<dt>Gamme de prix</dt><dd>Le prix public du modèle dans l'API de son fournisseur, par million de jetons. Il situe la catégorie du modèle ; ce n'est pas ce que ces runs ont coûté.</dd>",
    "</dl>",
  ].join("\n");
}

// Valeurs d'un indicateur principal : la plage, et chaque mesure liée.
function indicatorSpread(section: ReportSection, id: IndicatorId, format: (value: number) => string): string {
  const indicator = section.profile.indicators[id];
  if (indicator.runs.length === 0) return '<span class="neutral">aucune mesure</span>';
  const values = indicator.runs.map(({ measureId, value }) => `${link(`${TECHNICAL_PAGE}#${measureAnchor(measureId)}`, `${measureNumber(section, measureId)}`)}&nbsp;: ${escapeHtml(format(value))}`);
  const range = indicator.min === undefined || indicator.max === undefined ? "" : rangeOf([indicator.min, indicator.max], format);
  return `${escapeHtml(range)} <span class="runs">(${unitOf(section).one === "run" ? "run" : "mesure"} ${values.join(", ")})</span>`;
}

// « 3 » ou « de 2 à 4 » : du minimum au maximum des valeurs.
export function rangeOf(values: readonly number[], format: (value: number) => string): string {
  const min = format(Math.min(...values));
  const max = format(Math.max(...values));
  return min === max ? min : `de ${min} à ${max}`;
}

function unitOf(section: ReportSection): { one: string; many: string } {
  return section.kind === "demonstration" ? { one: "mesure", many: "mesures" } : { one: "run", many: "runs" };
}

// « mesure complète », « runs complets ».
// « aucun run complet », « Aucune mesure complète ».
function noComplete(section: ReportSection, capital = false): string {
  return `${capital ? "A" : "a"}${section.kind === "demonstration" ? "ucune" : "ucun"} ${completeWord(section, 1)}`;
}

function completeWord(section: ReportSection, n: number): string {
  const demonstration = section.kind === "demonstration";
  return n === 1 ? (demonstration ? "mesure complète" : "run complet") : demonstration ? "mesures complètes" : "runs complets";
}

// Un lancement de l'agent : ses mesures, ou l'arrêt compté qu'il est (#286,
// relecture de #287, point 3), lié à sa ligne des arrêts.
export function launchIds({ candidate, measureIds }: { candidate: string; measureIds: readonly string[] }): readonly string[] {
  return measureIds.length > 0 ? measureIds : [candidate];
}

function measureNumber(section: ReportSection, measureId: string): number {
  return runNumber(section, measureId);
}

// Liens vers les mesures d'une section, numérotées dans l'ordre du profil.
function runLinks(section: ReportSection, ids: readonly string[]): string {
  return ids.map((id) => `<a href="${TECHNICAL_PAGE}#${escapeHtml(measureAnchor(id))}" title="${escapeHtml(id)}">${unitOf(section).one === "run" ? "run" : "m"}${measureNumber(section, id)}</a>`).join(" ");
}

// Liens vers les mesures de l'original, numérotées R1 à Rn.
function referenceLinks(chosen: readonly MeasureEntry[], references: readonly ReferenceEntry[] | readonly MeasureEntry[]): string {
  return chosen.map(({ measureId }) => `<a href="${TECHNICAL_PAGE}#${escapeHtml(measureAnchor(measureId))}" title="${escapeHtml(measureId)}">R${references.findIndex((entry) => entry.measureId === measureId) + 1}</a>`).join(" ");
}

function count(value: number, one: string, many = `${one}s`): string {
  return `${value} ${value === 1 ? one : many}`;
}
