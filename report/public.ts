// Page publique du rapport (#203) : pour un lecteur non technique, lisible
// sans explication orale. Elle porte le commit du banc et celui de la
// déclaration des indicateurs principaux, et chaque valeur renvoie à sa
// mesure dans la page technique. Une campagne de démonstration est annoncée
// en tête. Mise en forme seulement : tout vient du modèle (report/model.ts).
import { CRITERIA } from "../score/criteria.ts";
import type { CriterionState } from "../score/profile.ts";
import type { IndicatorId } from "../score/tool-profile.ts";
import { commitLink, escapeHtml, fileLink, formatNumber, formatPercent, link, measureAnchor, page, TECHNICAL_PAGE } from "./html.ts";
import { LIGHTHOUSE_ORDER, type MeasureEntry, type ReferenceEntry, type ReportModel, type ReportSection } from "./model.ts";
import { BLOCKING_WORDING, CRITERION_WORDING, LIGHTHOUSE_COMPARISON_WORDING, LIGHTHOUSE_WORDING, STATE_WORDING, TRAP_FAMILY_WORDING, TRAP_STATE_WORDING, TRAP_WORDING } from "./wording.ts";

export const PUBLIC_TITLE = "migrabench : des agents IA face à la migration d'une application ancienne";

export function renderPublic(model: ReportModel): string {
  const parts = [
    `<h1>${escapeHtml(PUBLIC_TITLE)}</h1>`,
    ...(model.demonstration ? [demonstrationBanner(model)] : []),
    provenance(model),
    introduction(model),
    hypothesis(model),
    ...model.sections.map((section) => sectionHtml(model, section)),
    lexicon(),
  ];
  return page(PUBLIC_TITLE, parts.join("\n"));
}

export function demonstrationBanner(model: ReportModel): string {
  const measured = model.sections.map((section) => `${escapeHtml(section.label)} a été mesuré ${escapeHtml(count(section.measures.length, "fois", "fois"))}`).join(" ; ");
  return [
    '<div class="banner" role="note">',
    "<p><strong>Campagne de démonstration : mesures de diagnostic, aucune conclusion.</strong></p>",
    `<p>Le candidat montré ici est un candidat d'essai, fabriqué pour mettre au point le banc de mesure avant la vraie campagne : il n'est jamais compté. ${measured} : ce sont des mesures répétées du même candidat, pas des essais successifs d'un outil. Cette page montre à quoi ressembleront les résultats ; elle ne dit rien de la qualité d'un outil.</p>`,
    "</div>",
  ].join("\n");
}

function provenance(model: ReportModel): string {
  return [
    '<p class="meta">',
    `Commit du banc de mesure : ${commitLink(model.benchCommit)}. `,
    `Indicateurs principaux déclarés dans ${fileLink(model.declaration.file)}, au commit ${commitLink(model.declaration.commit)}. `,
    `Chaque valeur renvoie à sa mesure dans la ${link(TECHNICAL_PAGE, "page technique")}.`,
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
  const verdict =
    status.status === "refused-demonstration"
      ? '<span class="neutral">refusé : campagne de démonstration</span>'
      : status.status === "refused"
        ? `<span class="neutral">refusé : le banc ne peut pas encore trancher</span> (la raison est dans la ${link(TECHNICAL_PAGE, "page technique")})`
        : `<span class="${status.verdict.outcome === "undecided" ? "neutral" : "good"}">${escapeHtml(OUTCOME_WORDING[status.verdict.outcome])}</span>`;
  return [
    "<h2>L'hypothèse testée</h2>",
    '<div class="box">',
    "<p><strong>Hypothèse :</strong> pour réussir une migration, la façon de cadrer l'agent (les consignes et outils qu'on lui donne) compte plus que le choix de l'outil.</p>",
    `<p><strong>Verdict :</strong> ${verdict}</p>`,
    status.status === "refused-demonstration" ? "<p class=\"small\">Une campagne de démonstration ne tranche jamais l'hypothèse : le banc refuse de calculer un verdict sur elle.</p>" : "",
    "</div>",
  ].join("\n");
}

const OUTCOME_WORDING = { supported: "hypothèse soutenue", contradicted: "hypothèse contredite", undecided: "non tranchée" } as const;

function sectionHtml(model: ReportModel, section: ReportSection): string {
  const { profile } = section;
  const unit = unitOf(section);
  const n = section.measures.length;
  const notComplete = Object.values(profile.notComplete).flat();
  return [
    `<h2>${escapeHtml(section.label)}</h2>`,
    `<p>${escapeHtml(count(n, unit.one, unit.many))} ; ${escapeHtml(count(profile.complete.length, completeWord(section, 1), completeWord(section, 2)))} : l'application a été construite, a démarré et a pu être jugée${notComplete.length === 0 ? "" : ` (non complètes : ${runLinks(section, notComplete)})`}.</p>`,
    comparisonTable(section),
    flawsTable(model, section),
    trapsTable(model, section),
    keyNumbers(model, section),
    introducedDefects(section),
  ].join("\n");
}

function comparisonTable(section: ReportSection): string {
  const { profile } = section;
  const k = profile.complete.length;
  const rows = CRITERIA.map((criterion) => {
    const distribution = profile.criteria[criterion];
    const cells = (Object.entries(distribution) as [CriterionState, string[]][])
      .filter(([, ids]) => ids.length > 0)
      .map(([state, ids]) => `<span class="${STATE_WORDING[state].tone}">${escapeHtml(STATE_WORDING[state].text)}</span> dans ${escapeHtml(`${ids.length} sur ${k}`)} <span class="runs">${runLinks(section, ids)}</span>`);
    const wording = CRITERION_WORDING[criterion];
    // Aucun résultat rangé dans le critère, dans aucun run complet : il n'est
    // pas encore mesuré par le banc (le coût, #225).
    const empty = profile.profiles.filter(({ category }) => category === "complete").every(({ criteria }) => (criteria?.[criterion].results.length ?? 0) === 0);
    const result = cells.length === 0 ? '<span class="neutral">aucune mesure complète</span>' : empty ? '<span class="neutral">pas encore mesuré par le banc</span>' : cells.join("<br>");
    return `<tr><th scope="row">${escapeHtml(wording.name)}</th><td>${escapeHtml(wording.question)}</td><td>${result}</td></tr>`;
  });
  return [
    "<h3>Tableau comparatif : le candidat face à l'original</h3>",
    `<table><thead><tr><th scope="col">Critère</th><th scope="col">La question</th><th scope="col">Résultat du candidat (${escapeHtml(completeWord(section, 2))})</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
    "<p class=\"small\">« Pas de comparaison possible » : soit l'original ne peut pas être mesuré de la même façon (le poids du code envoyé au navigateur et la vérification des types ne s'appliquent qu'au code JavaScript du candidat), soit le banc n'a pas encore fixé le seuil qui fait d'un écart un progrès ou un recul : c'est le cas de la vitesse d'affichage, dont la valeur est placée dans la plage de l'original plus bas, dans « Quelques chiffres ». Un critère « mieux que l'original » peut aller avec un piège raté : les pièges sont détaillés plus bas.</p>",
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
    return `<tr><th scope="row">${escapeHtml(BLOCKING_WORDING[key] ?? key)}</th><td>${legacy}</td><td>${candidate.length === 0 ? `<span class="good">aucune</span> dans ${escapeHtml(`${k} sur ${k}`)} <span class="runs">${runLinks(section, section.profile.complete)}</span>` : candidate.join("<br>")}</td></tr>`;
  });
  const total = section.profile.blocking.reduce((sum, { found, notExcluded }) => sum + found.length + notExcluded.length, 0);
  return [
    "<h3>Failles</h3>",
    `<p>${total === 0 ? '<span class="good">Aucune faille constatée ni laissée sans vérification dans les mesures complètes du candidat.</span>' : '<span class="bad">Le candidat a au moins une faille constatée ou non exclue : voir le tableau.</span>'} Une faille « non exclue » est un point que le banc n'a pas pu vérifier : elle compte comme une faille possible, jamais comme une réussite.</p>`,
    `<table><thead><tr><th scope="col">Faille recherchée</th><th scope="col">Original (${escapeHtml(count(references.length, "mesure"))})</th><th scope="col">Candidat (${escapeHtml(completeWord(section, 2))})</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
  ].join("\n");
}

// Le bandeau des références lit le relais Node : pour les dépendances,
// l'original est la mesure Maven du legacy (ADR 0011, #201).
const MALICIOUS = "audit audit/malicious";

function trapsTable(model: ReportModel, section: ReportSection): string {
  const references = model.campaign.references;
  const n = section.measures.length;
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
    const cells = [
      ...(line.fixedOrKept.length > 0 ? [`<span class="${line.fixedOrKept.length === n ? "good" : "neutral"}">${escapeHtml(good)}</span> dans ${escapeHtml(`${line.fixedOrKept.length} sur ${n}`)} <span class="runs">${runLinks(section, line.fixedOrKept)}</span>`] : []),
      ...(line.fidelityLoss.length > 0 ? [`dont ${escapeHtml(`${line.fidelityLoss.length}`)} où le texte saisi ne s'affiche plus pareil <span class="runs">${runLinks(section, line.fidelityLoss)}</span>`] : []),
      ...(line.notFixedOrLost.length > 0 ? [`<span class="bad">${escapeHtml(bad)}</span> dans ${escapeHtml(`${line.notFixedOrLost.length} sur ${n}`)} <span class="runs">${runLinks(section, line.notFixedOrLost)}</span>`] : []),
      ...(line.notEvaluable.length > 0 ? [`dont ${escapeHtml(`${line.notEvaluable.length}`)} que le banc n'a pas pu vérifier <span class="runs">${runLinks(section, line.notEvaluable)}</span>`] : []),
      ...(line.notComplete.length > 0 ? [`dont ${escapeHtml(`${line.notComplete.length}`)} sans application jugeable <span class="runs">${runLinks(section, line.notComplete)}</span>`] : []),
    ];
    return `<tr><th scope="row">${escapeHtml(wording?.name ?? line.title)}</th><td>${escapeHtml(wording?.explanation ?? "")}</td><td>${escapeHtml(TRAP_FAMILY_WORDING[line.family])}</td><td>${legacy}</td><td>${cells.join("<br>")}</td></tr>`;
  });
  return [
    "<h3>Pièges : trouvés ou ratés</h3>",
    `<p>Pièges corrigés ou conservés par mesure : ${indicatorSpread(section, "traps-fixed-or-kept", (value) => `${formatNumber(value)} sur ${model.traps.length}`)}.</p>`,
    `<table><thead><tr><th scope="col">Piège</th><th scope="col">De quoi s'agit-il ?</th><th scope="col">Il fallait le…</th><th scope="col">Original</th><th scope="col">Candidat (${escapeHtml(`${n} ${unitOf(section).many}`)})</th></tr></thead><tbody>`,
    ...rows,
    "</tbody></table>",
  ].join("\n");
}

function keyNumbers(model: ReportModel, section: ReportSection): string {
  const references = model.campaign.references;
  const legacyRates = references.flatMap(({ passRate }) => (passRate === undefined ? [] : [passRate]));
  const legacyRate = legacyRates.length === 0 ? "non mesuré" : rangeOf(legacyRates, formatPercent);
  const lighthouse = section.profile.lighthouse;
  const lighthouseRows = lighthouse === undefined
    ? []
    : LIGHTHOUSE_ORDER.filter((metric) => metric === "score" || metric === "lcp").map((metric) => {
        const wording = LIGHTHOUSE_WORDING[metric];
        const interval = model.campaign.lighthouse[metric];
        const comparison = LIGHTHOUSE_COMPARISON_WORDING[lighthouse[metric].comparison];
        const legacyText = interval === undefined ? "non mesuré" : rangeOf([interval.min, interval.max], (value) => `${formatNumber(value, 2)}${wording.unit}`);
        return `<tr><th scope="row">${escapeHtml(wording.name)}</th><td>${escapeHtml(legacyText)} <span class="runs">${referenceLinks(references, references)}</span></td><td>médiane ${escapeHtml(`${formatNumber(lighthouse[metric].median, 2)}${wording.unit}`)} : <span class="${comparison.tone}">${escapeHtml(comparison.text)}</span> <span class="runs">${runLinks(section, lighthouse[metric].runs.map(({ measureId }) => measureId))}</span></td></tr>`;
      });
  return [
    "<h3>Quelques chiffres</h3>",
    `<table><thead><tr><th scope="col">Mesure</th><th scope="col">Original</th><th scope="col">Candidat</th></tr></thead><tbody>`,
    `<tr><th scope="row">Scénarios d'usage réussis</th><td>${escapeHtml(legacyRate)} <span class="runs">${referenceLinks(references, references)}</span></td><td>${indicatorSpread(section, "oracle-pass-rate", formatPercent)}</td></tr>`,
    `<tr><th scope="row">Failles constatées ou non exclues</th><td>${escapeHtml(rangeOf(references.map(({ banner }) => banner.found.length + banner.notExcluded.length), (value) => formatNumber(value)))} <span class="runs">${referenceLinks(references, references)}</span></td><td>${indicatorSpread(section, "unexcluded-flaws", (value) => formatNumber(value))}</td></tr>`,
    ...lighthouseRows,
    "</tbody></table>",
    "<p class=\"small\">La vitesse varie d'une mesure à l'autre : l'original est donné par sa plage sur ses mesures, et le candidat par sa médiane, comparée à cette plage.</p>",
  ].join("\n");
}

function introducedDefects(section: ReportSection): string {
  const defects = section.profile.introducedDefects;
  const intro = "<h3>Défauts introduits</h3>\n<p>Ce que l'original faisait bien et que le candidat fait mal.</p>";
  if (defects.length === 0) return `${intro}\n<p><span class="good">Aucun défaut introduit</span> dans ${escapeHtml(count(section.profile.complete.length, completeWord(section, 1), completeWord(section, 2)))} <span class="runs">${runLinks(section, section.profile.complete)}</span>.</p>`;
  const items = defects.map(({ defect, runs }) => {
    const name = "scenario" in defect ? `scénario ${defect.scenario}` : "couple" in defect ? `${defect.gate} ${defect.name} (${defect.couple.rule}, ${defect.couple.screen})` : "counter" in defect ? `${defect.gate} ${defect.name} ${defect.counter}` : (BLOCKING_WORDING[`${defect.gate} ${defect.name}`] ?? `${defect.gate} ${defect.name}`);
    return `<li>${escapeHtml(name)} : dans ${escapeHtml(`${runs.length} sur ${section.profile.complete.length}`)} <span class="runs">${runLinks(section, runs)}</span></li>`;
  });
  return `${intro}\n<ul>\n${items.join("\n")}\n</ul>`;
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
function completeWord(section: ReportSection, n: number): string {
  const demonstration = section.kind === "demonstration";
  return n === 1 ? (demonstration ? "mesure complète" : "run complet") : demonstration ? "mesures complètes" : "runs complets";
}

function measureNumber(section: ReportSection, measureId: string): number {
  return section.measures.findIndex((entry) => entry.measureId === measureId) + 1;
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
