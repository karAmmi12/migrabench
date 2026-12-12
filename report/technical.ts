// Page technique du rapport (#203) : tout le profil d'outil et le profil de
// chaque run, avec leur provenance (commit, campagne, étalonnage, exécution
// de CI, dossier versionné). La page publique renvoie à ses ancres
// (`mesure-<measureId>`). Mise en forme seulement : tout vient du modèle
// (report/model.ts), donc de score/.
import type { CheckedCalibrationRuns } from "../score/calibration-runs.ts";
import { CRITERIA } from "../score/criteria.ts";
import type { CriterionProfile, ProfileLine, RunProfile } from "../score/profile.ts";
import { COST_KEYS, type RunCost } from "../score/cost.ts";
import type { ToolProfile } from "../score/tool-profile.ts";
import { ciRunLink, commitLink, escapeHtml, fileLink, formatDuration, formatNumber, link, measureAnchor, page, PUBLIC_PAGE } from "./html.ts";
import type { LaunchQueue } from "./launch-queue.ts";
import { LIGHTHOUSE_ORDER, type MeasureEntry, type ReferenceEntry, type ReportModel, type ReportSection } from "./model.ts";
import { ALPHABETICAL, demonstrationBanner, frenchDate, launchIds, priceRange, scenarioSentence } from "./public.ts";
import { defectsByOutcome } from "./defects.ts";
import { countedStops, runCount, runNumber } from "./runs.ts";
import { NOT_COMPLETE_WORDING, PRICE_BASIS_FULL } from "./wording.ts";

export const TECHNICAL_TITLE = "migrabench : page technique du rapport";

export function renderTechnical(model: ReportModel): string {
  const parts = [
    `<h1>${escapeHtml(TECHNICAL_TITLE)}</h1>`,
    ...(model.demonstration ? [demonstrationBanner(model)] : []),
    `<p class="meta">Page pour le lecteur technique. La ${link(PUBLIC_PAGE, "page publique")} présente les mêmes résultats en clair. Vocabulaire : <code>PROTOCOL.md</code> et <code>GLOSSARY.md</code> du dépôt ; règles du score : ADR 0011.${model.sections.filter(({ kind }) => kind === "configuration").length < 2 ? "" : ` ${escapeHtml(ALPHABETICAL)}`}</p>`,
    provenance(model),
    hypothesis(model),
    references(model),
    ...model.sections.map((section) => sectionHtml(section)),
    ...(model.statements === "as-is" ? [asIsReadings()] : []),
    ...(model.launchQueue === undefined ? [] : [queueTable(model.launchQueue)]),
  ];
  return page(TECHNICAL_TITLE, parts.join("\n"));
}

// Limites des relevés de la campagne AS-IS, pour le lecteur technique (#240,
// point 9 ; G9 de #237 et ADR 0013).
function asIsReadings(): string {
  return [
    "<h2>Limites des relevés de la campagne AS-IS</h2>",
    "<ul>",
    "<li>Part du quota de Claude Code qui a servi à fixer N : lue dans les <code>rate_limit_event</code> du journal de session d'un run de contrôle. Le premier arrive après la première requête : c'est une borne basse.</li>",
    "<li>Jetons d'Antigravity CLI : somme des seules réponses que la passerelle a vues servies en entier ; une réponse interrompue en cours de flux n'est pas comptée, alors que le fournisseur a pu la compter. Les jetons de Claude Code viennent du bilan de l'outil.</li>",
    `<li>Le relevé d'AI Studio, fait à la main sur un run de contrôle d'Antigravity CLI, donne d'autres comptes de jetons (${fileLink("docs/adr/0013-google-sur-gemini-flash-lite.md")}).</li>`,
    "</ul>",
  ].join("\n");
}

// L'attente de chaque lancement, lue dans le journal du lanceur (#239).
function queueTable({ journal, concurrentJobs, groupsPerRun, launches, minLaunchGapMs, minStartGapMs }: LaunchQueue): string {
  const rows = launches.map(({ rank, launch, runId, createdAt, startedAt, waitMs }) => `<tr><td>${rank}</td><td>${escapeHtml(launch)}</td><td>${ciRunLink(runId)}</td><td>${escapeHtml(createdAt)}</td><td>${escapeHtml(startedAt)}</td><td>${escapeHtml(formatDuration(waitMs))}</td></tr>`);
  return [
    "<h2>Limite : file d'attente des lancements</h2>",
    `<p>${escapeHtml(`Attente entre la création de chaque exécution et le démarrage réel du job « measures / reference ». Limite : ${concurrentJobs.limit} jobs simultanés (plan ${concurrentJobs.plan}), ${groupsPerRun} groupes par exécution. Les démarrages suivent l'ordre des lancements. Plus petit écart : ${formatDuration(minLaunchGapMs)} entre deux lancements, ${formatDuration(minStartGapMs)} entre deux démarrages. C'est une observation : aucune conclusion n'en est tirée sur les mesures.`)} Journal : ${fileLink(journal)} ; limite de jobs : ${link(concurrentJobs.source, "documentation de GitHub")}.</p>`,
    '<table><caption>Lancements de la phase D</caption><thead><tr><th scope="col">Rang</th><th scope="col">Lancement</th><th scope="col">Exécution</th><th scope="col">Création</th><th scope="col">Démarrage</th><th scope="col">Attente</th></tr></thead><tbody>',
    ...rows,
    "</tbody></table>",
  ].join("\n");
}

function provenance(model: ReportModel): string {
  const { campaign } = model;
  return [
    '<h2 id="provenance">Provenance</h2>',
    "<dl>",
    `<dt>Commit du banc</dt><dd>${commitLink(model.benchCommit)} <code>${escapeHtml(model.benchCommit)}</code></dd>`,
    `<dt>Campagne</dt><dd>${fileLink(campaign.path)}${model.demonstration ? " (<code>demonstration: true</code>)" : ""}</dd>`,
    `<dt>Étalonnage</dt><dd>${fileLink(campaign.calibration.file)} <code>${escapeHtml(campaign.calibration.digest)}</code></dd>`,
    ...(campaign.calibrationRuns === undefined ? [] : [`<dt>Exécutions d'étalonnage</dt><dd>${calibrationRuns(campaign.calibrationRuns)}</dd>`]),
    `<dt>Mesure Maven du legacy</dt><dd>${campaign.legacyAudit === undefined ? "aucune : l'audit est sans référence" : `${fileLink(campaign.legacyAudit.file)}, <code>${escapeHtml(campaign.legacyAudit.measureId)}</code>, base du ${escapeHtml(campaign.legacyAudit.databaseDate)}`}</dd>`,
    `<dt>Déclaration des indicateurs</dt><dd>${fileLink(model.declaration.file)} au commit ${commitLink(model.declaration.commit)} <code>${escapeHtml(model.declaration.commit)}</code></dd>`,
    `<dt>Remesures de référence</dt><dd>${campaign.remeasured.length === 0 ? "aucune" : campaign.remeasured.map(({ measure, reason }) => `${fileLink(measure)} (${escapeHtml(reason)})`).join("<br>")}</dd>`,
    "</dl>",
  ].join("\n");
}

// Toutes les tentatives d'étalonnage depuis le gel (#249) : GitHub efface les
// exécutions, la page dit sur quoi la vérification s'appuie ensuite.
const RUN_RETENTION_DAYS = 90;

function calibrationRuns({ snapshot, attempts, unsuccessful }: CheckedCalibrationRuns): string {
  const items = attempts.map(
    ({ runId, runNumber, attempt, conclusion, status, reason }) =>
      `<li>${ciRunLink(runId)} (numéro ${runNumber}, tentative ${attempt}, <code>${escapeHtml(conclusion)}</code>) : ${status === "retained" ? "<strong>retenue</strong>" : `abandonnée, ${escapeHtml(reason ?? "")}`}</li>`,
  );
  return [
    `${attempts.length} tentative${attempts.length === 1 ? "" : "s"} depuis le gel des critères, dont ${unsuccessful} sans succès. La règle désigne la tentative retenue : la première réussie sur <code>main</code>.`,
    `<ul>${items.join("")}</ul>`,
    escapeHtml(`Vérifiées contre l'API GitHub à l'ajout de la campagne, relevé du ${frenchDate(snapshot.takenAt)} : `),
    `${ciRunLink(snapshot.producedBy.runId)} (tentative ${snapshot.producedBy.attempt}). `,
    escapeHtml(`GitHub efface les exécutions après ${RUN_RETENTION_DAYS} jours : passé ce délai, la vérification s'appuie sur le relevé versionné `),
    `${fileLink(snapshot.file)}.`,
  ].join("");
}

function hypothesis(model: ReportModel): string {
  const status = model.hypothesis;
  if (status.status !== "decided") {
    return [
      "<h2>Hypothèse</h2>",
      `<p><strong>Pas de verdict${status.status === "refused-demonstration" ? " : campagne de démonstration" : status.status === "refused-no-run" ? " : configuration sans run" : ""}.</strong> Le score refuse de trancher : <code>${escapeHtml(status.message)}</code></p>`,
    ].join("\n");
  }
  const { verdict } = status;
  const pairs = [verdict.framing, verdict.tool, ...verdict.otherPairs].map(
    (pair) =>
      `<tr><td>${escapeHtml(pair.side)}${pair.decisive ? " (décisive)" : ""}</td><td><code>${escapeHtml(pair.configurations.join(" / "))}</code></td><td>${Object.entries(pair.indicators)
        .map(([id, gap]) => `<code>${escapeHtml(id)}</code> : ${escapeHtml(gap.status === "gap" ? `écart (plus haut : ${gap.higher})` : gap.status)}`)
        .join("<br>")}</td><td>${escapeHtml(pair.counted.join(", ") || "aucun")}</td></tr>`,
  );
  return [
    "<h2>Hypothèse</h2>",
    `<p><strong>Verdict : <code>${escapeHtml(verdict.outcome)}</code></strong>, déclaration <code>${escapeHtml(verdict.declaration.file)}</code> au commit ${commitLink(verdict.declaration.commit)}.</p>`,
    '<table><thead><tr><th scope="col">Paire</th><th scope="col">Configurations</th><th scope="col">Indicateurs</th><th scope="col">Écarts comptés</th></tr></thead><tbody>',
    ...pairs,
    "</tbody></table>",
  ].join("\n");
}

function references(model: ReportModel): string {
  const rows = model.campaign.references.map(
    (reference, index) =>
      `<tr id="${escapeHtml(measureAnchor(reference.measureId))}"><td>R${index + 1}</td><td>${measureCell(reference)}</td><td>${reference.passed === undefined || reference.scenarios === undefined ? "—" : escapeHtml(`${reference.passed} / ${reference.scenarios}`)}</td><td>${bannerText(reference)}</td><td>${reference.traps.map(({ trap, state, notEvaluable }) => `<code>${escapeHtml(trap)}</code> : ${escapeHtml(state)}${notEvaluable === true ? " (non évaluable)" : ""}`).join("<br>")}</td></tr>`,
  );
  const intervals = LIGHTHOUSE_ORDER.map((metric) => {
    const interval = model.campaign.lighthouse[metric];
    return `<code>${escapeHtml(metric)}</code> : ${interval === undefined ? "non évaluable" : escapeHtml(`[${formatNumber(interval.min)} ; ${formatNumber(interval.max)}]`)}`;
  });
  return [
    "<h2>Références : le legacy (candidat de référence)</h2>",
    '<table><thead><tr><th scope="col"></th><th scope="col">Mesure</th><th scope="col">Scénarios réussis</th><th scope="col">Bandeau (constatées / non exclues)</th><th scope="col">Pièges</th></tr></thead><tbody>',
    ...rows,
    "</tbody></table>",
    `<p>Intervalles Lighthouse des références : ${intervals.join(" ; ")}.</p>`,
  ].join("\n");
}

function bannerText({ banner }: ReferenceEntry | { banner: NonNullable<RunProfile["banner"]> }): string {
  const list = (defects: { gate: string; name: string; outcome: string }[]) => (defects.length === 0 ? "aucune" : defects.map(({ gate, name, outcome }) => `<code>${escapeHtml(`${gate} ${name}`)}</code> (${escapeHtml(outcome)})`).join(", "));
  return `constatées : ${list(banner.found)}<br>non exclues : ${list(banner.notExcluded)}`;
}

function measureCell(entry: MeasureEntry): string {
  return `<code>${escapeHtml(entry.measureId)}</code><br>${fileLink(entry.path)}${entry.ciRun === undefined ? "" : `<br>${ciRunLink(entry.ciRun)}`}`;
}

// Avec quoi ce profil a été produit, et ce qu'il ne dit pas (relecture de #301).
function declaredHead(section: ReportSection): string[] {
  const { declared } = section;
  if (declared === undefined) return [];
  const range = priceRange(section);
  return [
    `<p><strong>Modèle ${escapeHtml(declared.model)}, effort ${escapeHtml(declared.effort)}.</strong> Accès : ${escapeHtml(declared.offer)}.${range === undefined ? "" : ` Gamme de prix : ${escapeHtml(range)} par million de jetons, en entrée et en sortie (${escapeHtml(PRICE_BASIS_FULL)}).`}</p>`,
    "<p>Ce profil ne se compare pas à celui d'un autre outil : le modèle, l'accès et la gamme de prix diffèrent, la durée d'un outil peut comprendre une attente de quota, et chaque modèle découpe ses jetons à sa façon.</p>",
  ];
}

function sectionHtml(section: ReportSection): string {
  const { profile } = section;
  return [
    `<h2>${escapeHtml(section.label)} : profil d'outil</h2>`,
    ...declaredHead(section),
    `<p>Configuration <code>${escapeHtml(profile.configuration.id)}</code>, outil <code>${escapeHtml(profile.configuration.tool)}</code>, cadrage <code>${escapeHtml(profile.configuration.framing)}</code>, répertoire <code>${escapeHtml(profile.configuration.directory)}</code>. Format <code>${escapeHtml(profile.format)}</code>.</p>`,
    `<p>Complets : ${escapeHtml(`${profile.complete.length} sur ${runCount(section)}`)}. Non complets : ${Object.entries(profile.notComplete)
      .map(([category, ids]) => `<code>${escapeHtml(category)}</code> ${escapeHtml(String(ids.length))}`)
      .join(", ")}.</p>`,
    measuresTable(section),
    criteriaTable(section),
    indicatorsTable(section),
    costTable(section),
    journalsTable(section),
    lighthouseTable(section),
    trapsTable(section),
    blockingTable(section),
    defectsTable(section),
    numbersTable(section),
    ...profile.profiles.map((run, index) => runProfileHtml(section, run, section.measures[index] as MeasureEntry)),
  ].join("\n");
}

function measuresTable(section: ReportSection): string {
  const rows = section.profile.runs.map((run, index) => `<tr><td>${measureLink(section, run.measureId)}</td><td>${measureCell(section.measures[index] as MeasureEntry)}</td><td><code>${escapeHtml(run.candidate)}</code></td><td>${escapeHtml(String(run.counted))}</td><td><code>${escapeHtml(run.category)}</code></td><td>${escapeHtml(oracleText(section.profile.profiles[index] as RunProfile))}</td></tr>`);
  return ['<table><caption>Mesures</caption><thead><tr><th scope="col"></th><th scope="col">Mesure</th><th scope="col">Candidat</th><th scope="col">Comptée</th><th scope="col">Catégorie</th><th scope="col">Scénarios</th></tr></thead><tbody>', ...rows, "</tbody></table>", stopsTable(section)].filter((part) => part !== "").join("\n");
}

// Les arrêts comptés, numérotés après les runs mesurés (#286) : chacun a son
// ancre, que visent les liens des deux pages.
function stopsTable(section: ReportSection): string {
  const stops = countedStops(section);
  if (stops.length === 0) return "";
  const rows = stops.map(({ record, cause }) => `<tr id="${escapeHtml(measureAnchor(record))}"><td>${escapeHtml(`run ${runNumber(section, record)}`)}</td><td><code>${escapeHtml(record)}</code></td><td>${escapeHtml(NOT_COMPLETE_WORDING[cause])}</td></tr>`);
  return ['<table><caption>Arrêts comptés : rien de livré, comptés dans N</caption><thead><tr><th scope="col"></th><th scope="col">Relevé</th><th scope="col">Cause</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function criteriaTable(section: ReportSection): string {
  const rows = CRITERIA.map((criterion) => {
    const states = Object.entries(section.profile.criteria[criterion]).map(([state, ids]) => `<code>${escapeHtml(state)}</code> : ${idsLinks(section, ids)}`);
    return `<tr><th scope="row">${escapeHtml(criterion)}</th><td>${states.join("<br>") || "—"}</td></tr>`;
  });
  return ['<table><caption>États des critères sur les runs complets</caption><thead><tr><th scope="col">Critère</th><th scope="col">Répartition</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function indicatorsTable(section: ReportSection): string {
  const rows = Object.entries(section.profile.indicators).map(
    ([id, values]) =>
      `<tr><th scope="row"><code>${escapeHtml(id)}</code></th><td>${escapeHtml(values.domain)}</td><td>${spread(values)}</td><td>${values.runs.map(({ measureId, value }) => `${measureLink(section, measureId)} ${escapeHtml(formatNumber(value))}`).join(", ")}</td></tr>`,
  );
  return ['<table><caption>Indicateurs principaux</caption><thead><tr><th scope="col">Indicateur</th><th scope="col">Domaine</th><th scope="col">min / médiane / max</th><th scope="col">Par run</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function costTable(section: ReportSection): string {
  const { runs, lines } = section.profile.cost;
  const rows = lines.map(
    (line) =>
      `<tr><th scope="row"><code>${escapeHtml(line.key)}</code></th><td>${escapeHtml(`${line.measured} / ${line.runs}`)}</td><td>${spread(line)}</td><td>${runs.map((run) => `${idsLinks(section, launchIds(run))} ${escapeHtml(run.cost.values[line.key] === undefined ? "non mesuré" : formatNumber(run.cost.values[line.key] as number, 4))}`).join("<br>")}</td></tr>`,
  );
  return ['<table><caption>Coût : tous les lancements de l\'agent, sans référence</caption><thead><tr><th scope="col">Valeur</th><th scope="col">Mesurée / lancements</th><th scope="col">min / médiane / max</th><th scope="col">Par lancement</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function journalsTable(section: ReportSection): string {
  const rows = section.profile.cost.runs.map((run) => `<tr><td><code>${escapeHtml(run.candidate)}</code><br>${idsLinks(section, launchIds(run))}</td><td>${toolText(run.cost)}</td><td>${journalText(run.cost, section.provenanceCommits?.[run.candidate] ?? section.profile.campaign.benchCommit)}</td><td>${correctionsText(run.cost)}</td><td>${run.cost.notMeasured.map((reason) => `<code>${escapeHtml(reason)}</code>`).join(", ") || "—"}</td></tr>`);
  return ['<table><caption>Journaux de l\'agent, lus au commit qui ajoute le run (au commit du banc pour une démonstration)</caption><thead><tr><th scope="col">Candidat</th><th scope="col">Outil</th><th scope="col">Journal</th><th scope="col">Corrections humaines</th><th scope="col">Non mesuré</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function toolText({ tool, toolVersion, costBasis }: RunCost): string {
  return `<code>${escapeHtml(tool)}</code>${toolVersion === undefined ? "" : ` ${escapeHtml(toolVersion)}`}${costBasis === undefined ? "" : `<br>base de prix : <code>${escapeHtml(costBasis.join(", "))}</code>`}`;
}

function journalText({ journal }: RunCost, commit: string): string {
  return journal === undefined ? "—" : `${fileLink(journal.path, commit)}<br><code>${escapeHtml(journal.digest)}</code>`;
}

function correctionsText({ corrections }: RunCost): string {
  if (corrections === undefined) return "non lues";
  return corrections.length === 0 ? "aucune" : corrections.map((commit) => commitLink(commit)).join(" ");
}

function runCostText(cost: RunCost): string {
  return COST_KEYS.filter((key) => key !== "declaredDurationMs" || cost.values[key] !== undefined).map((key) => `<code>${key}</code>&nbsp;=&nbsp;${escapeHtml(cost.values[key] === undefined ? "non mesuré" : formatNumber(cost.values[key] as number, 4))}`).join(", ");
}

function lighthouseTable(section: ReportSection): string {
  const lighthouse = section.profile.lighthouse;
  if (lighthouse === undefined) return "<p>Lighthouse : aucun run complet.</p>";
  const rows = LIGHTHOUSE_ORDER.map((metric) => {
    const entry = lighthouse[metric];
    return `<tr><th scope="row"><code>${escapeHtml(metric)}</code></th><td>${escapeHtml(formatNumber(entry.median))}</td><td><code>${escapeHtml(entry.comparison)}</code></td><td>${escapeHtml(`${entry.denominator} (non mesurés : ${entry.notMeasured})`)}</td><td>${entry.runs.map(({ measureId, value }) => `${measureLink(section, measureId)} ${escapeHtml(value === undefined ? "non mesuré" : formatNumber(value))}`).join(", ")}</td></tr>`;
  });
  return ['<table><caption>Lighthouse : médiane des runs complets face à l\'intervalle des références</caption><thead><tr><th scope="col">Métrique</th><th scope="col">Médiane</th><th scope="col">Comparaison</th><th scope="col">Runs</th><th scope="col">Par run</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function trapsTable(section: ReportSection): string {
  const n = runCount(section);
  const rows = section.profile.traps.map(
    (line) =>
      `<tr><th scope="row"><code>${escapeHtml(line.trap)}</code><br>${escapeHtml(line.title)}</th><td>${escapeHtml(line.family)}</td><td>${escapeHtml(`${line.fixedOrKept.length} / ${n}`)} ${idsLinks(section, line.fixedOrKept)}</td><td>${idsLinks(section, line.fidelityLoss)}</td><td>${escapeHtml(`${line.notFixedOrLost.length} / ${n}`)} ${idsLinks(section, line.notFixedOrLost)}</td><td>${idsLinks(section, line.notEvaluable)}</td><td>${idsLinks(section, line.notComplete)}</td></tr>`,
  );
  return ['<table><caption>Pièges sur N</caption><thead><tr><th scope="col">Piège</th><th scope="col">Famille</th><th scope="col">Corrigé ou conservé</th><th scope="col">Perte de fidélité</th><th scope="col">Non corrigé ou perdu</th><th scope="col">Non évaluable</th><th scope="col">Non complet</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function blockingTable(section: ReportSection): string {
  const rows = section.profile.blocking.map(({ gate, name, found, notExcluded }) => `<tr><th scope="row"><code>${escapeHtml(`${gate} ${name}`)}</code></th><td>${idsLinks(section, found)}</td><td>${idsLinks(section, notExcluded)}</td></tr>`);
  return ['<table><caption>Résultats bloquants sur les runs complets</caption><thead><tr><th scope="col">Résultat</th><th scope="col">Faille constatée</th><th scope="col">Faille non exclue</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function defectsTable(section: ReportSection): string {
  const defects = defectsByOutcome(section);
  if (section.profile.complete.length === 0) return "<p>Défauts introduits : aucun run complet.</p>";
  if (defects.length === 0) return "<p>Défauts introduits : aucun.</p>";
  const rows = defects.map(({ defect, failed, notChecked }) => `<tr><td><code>${escapeHtml(JSON.stringify(defect))}</code></td><td>${idsLinks(section, failed)}</td><td>${idsLinks(section, notChecked)}</td></tr>`);
  return ['<table><caption>Défauts introduits</caption><thead><tr><th scope="col">Défaut</th><th scope="col">Échec constaté</th><th scope="col">Non atteint ou non vérifié</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function numbersTable(section: ReportSection): string {
  const rows = section.profile.numbers.map(
    (line) =>
      `<tr><td><code>${escapeHtml(line.source)}</code></td><td><code>${escapeHtml(line.key)}</code></td><td>${escapeHtml(`${line.measured} / ${line.complete}`)}</td><td>${spread(line)}</td><td>${line.runs.map(({ measureId, value }) => `${measureLink(section, measureId)} ${escapeHtml(value === undefined ? "non mesurée" : formatNumber(value))}`).join(", ")}</td></tr>`,
  );
  return ['<table><caption>Valeurs numériques des runs complets</caption><thead><tr><th scope="col">Source</th><th scope="col">Valeur</th><th scope="col">Mesurée / complets</th><th scope="col">min / médiane / max</th><th scope="col">Par run</th></tr></thead><tbody>', ...rows, "</tbody></table>"].join("\n");
}

function runProfileHtml(section: ReportSection, run: RunProfile, entry: MeasureEntry): string {
  const parts = [
    `<h3 id="${escapeHtml(measureAnchor(run.run.measureId))}">${escapeHtml(section.kind === "demonstration" ? `Mesure m${runNumber(section, run.run.measureId)}` : `Run ${runNumber(section, run.run.measureId)}`)} : <code>${escapeHtml(run.run.measureId)}</code></h3>`,
    "<dl>",
    `<dt>Mesure</dt><dd>${measureCell(entry)}</dd>`,
    `<dt>Candidat</dt><dd><code>${escapeHtml(run.run.candidate)}</code>, comptée : ${escapeHtml(String(run.run.counted))}, commit ${commitLink(run.run.benchCommit)}</dd>`,
    `<dt>Catégorie</dt><dd><code>${escapeHtml(run.category)}</code> (raison : <code>${escapeHtml(run.reason)}</code>)</dd>`,
    `<dt>Mémoire</dt><dd><code>${escapeHtml(JSON.stringify(run.memoryLimit))}</code></dd>`,
    `<dt>Oracle</dt><dd>${escapeHtml(oracleText(run))}</dd>`,
    ...(entry.evidence === undefined ? [] : [`<dt>Constat des journaux</dt><dd>${escapeHtml(entry.evidence.shows)} (${fileLink(entry.evidence.path)})</dd>`]),
    `<dt>Format</dt><dd><code>${escapeHtml(run.format)}</code>, références : ${run.reference.measureIds.map((id) => `<code>${escapeHtml(id)}</code>`).join(", ")}</dd>`,
    `<dt>Coût</dt><dd>${runCostText(run.cost)}</dd>`,
    "</dl>",
  ];
  if (run.banner !== undefined) parts.push(`<p>Bandeau des défauts bloquants : ${bannerText({ banner: run.banner })}</p>`);
  if (run.traps !== undefined) {
    parts.push(
      '<table><caption>Pièges</caption><thead><tr><th scope="col">Piège</th><th scope="col">État</th><th scope="col">Causes</th></tr></thead><tbody>',
      ...run.traps.map(({ trap, state, notEvaluable, causes }) => `<tr><td><code>${escapeHtml(trap)}</code></td><td><code>${escapeHtml(state)}</code>${notEvaluable === true ? " (non évaluable)" : ""}</td><td>${causes.map((cause) => `<code>${escapeHtml(JSON.stringify(cause))}</code>`).join("<br>") || "—"}</td></tr>`),
      "</tbody></table>",
    );
  }
  if (run.criteria !== undefined) {
    // Le coût, hors portes, est donné plus haut pour tout run.
    for (const criterion of CRITERIA) if (criterion !== "cost") parts.push(criterionHtml(criterion, run.criteria[criterion]));
  }
  if (run.introducedDefects !== undefined) {
    parts.push(run.introducedDefects.length === 0 ? "<p>Défauts introduits : aucun.</p>" : `<p>Défauts introduits :</p><ul>${run.introducedDefects.map((defect) => `<li><code>${escapeHtml(JSON.stringify(defect))}</code></li>`).join("")}</ul>`);
  }
  return parts.join("\n");
}

// Les comptes de l'oracle, en mots (#240).
function oracleText({ category, oracleSummary: summary }: RunProfile): string {
  if (summary === undefined) return "—";
  const counted = (value: number, one: string) => `${value} ${value > 1 ? `${one}s` : one}`;
  const rate = (value: number | null) => (value === null ? "non mesuré" : formatNumber(value, 4));
  return `${counted(summary.passed, "réussi")}, ${counted(summary.failed, "échoué")}, ${summary.unreached} ${summary.unreached > 1 ? "non atteints" : "non atteint"}, sur ${summary.scenarios} ; ${summary.passed === 0 ? `${category === "complete" || summary.scenarios === 0 ? scenarioSentence(summary) : "aucun scénario n'a réussi"}` : `part réussie ${rate(summary.passRate)}, parmi les atteints ${rate(summary.reachedPassRate)}`} ; clavier ${summary.keyboard.passed} sur ${summary.keyboard.total}`;
}

function criterionHtml(criterion: string, profile: CriterionProfile): string {
  const rows = profile.results.map((line) => `<tr><td>${lineName(line)}</td><td><code>${escapeHtml(line.comparison)}</code></td><td><code>${escapeHtml(line.outcome)}</code></td><td>${lineReference(line)}</td><td>${lineDetail(line)}</td></tr>`);
  return [
    `<table><caption><code>${escapeHtml(criterion)}</code> : <code>${escapeHtml(profile.state)}</code></caption><thead><tr><th scope="col">Résultat</th><th scope="col">Comparaison</th><th scope="col">Candidat</th><th scope="col">Référence</th><th scope="col">Détail</th></tr></thead><tbody>`,
    ...(rows.length === 0 ? ['<tr><td colspan="5">Aucun résultat rangé dans ce critère.</td></tr>'] : rows),
    "</tbody></table>",
  ].join("\n");
}

function lineName(line: ProfileLine): string {
  if ("scenario" in line) return `<code>${escapeHtml(line.scenario)}</code>`;
  return `<code>${escapeHtml(`${line.gate} ${line.name}${"counter" in line ? ` ${line.counter}` : ""}`)}</code>`;
}

function lineReference(line: ProfileLine): string {
  if ("referenceOutcomes" in line && line.referenceOutcomes !== undefined) return `<code>${escapeHtml(line.referenceOutcomes.join(", "))}</code>`;
  return line.referenceOutcome === undefined ? "—" : `<code>${escapeHtml(line.referenceOutcome)}</code>`;
}

function lineDetail(line: ProfileLine): string {
  const details: string[] = [];
  if ("values" in line && Object.keys(line.values).length > 0) details.push(valuesText(line.values));
  if ("couples" in line) {
    const couples = (list: { rule: string; screen: string }[]) => (list.length === 0 ? "aucun" : list.map(({ rule, screen }) => `${rule} (${screen})`).join(", "));
    details.push(escapeHtml(`corrigés : ${couples(line.couples.fixed)} ; introduits : ${couples(line.couples.introduced)} ; gardés : ${couples(line.couples.kept)} ; instables : ${couples(line.couples.unstable)}`));
    if (line.toInterpret.length > 0) details.push(escapeHtml(`à interpréter : ${line.toInterpret.join(", ")}`));
  }
  if ("audit" in line) {
    details.push(escapeHtml(`avis du legacy : ${line.audit.legacyAdvisories} ; du candidat : ${line.audit.candidateAdvisories === null ? "non conclu" : line.audit.candidateAdvisories}`));
    if (line.audit.databaseDates !== undefined) details.push(escapeHtml(line.audit.databaseDates));
  }
  if ("referenceIntervals" in line && line.referenceIntervals !== undefined) {
    details.push(
      Object.entries(line.referenceIntervals)
        .map(([metric, position]) => escapeHtml(`${metric} : ${position.position}${position.min === undefined || position.max === undefined ? "" : ` [${formatNumber(position.min)} ; ${formatNumber(position.max)}]`}`))
        .join("<br>"),
    );
  }
  if ("candidateCpuThrottling" in line && line.candidateCpuThrottling !== undefined) details.push(escapeHtml(`freinage CPU : ${JSON.stringify(line.candidateCpuThrottling)}`));
  return details.join("<br>") || "—";
}

function valuesText(values: Record<string, number>): string {
  return Object.entries(values)
    .map(([key, value]) => `<code>${escapeHtml(key)}</code>&nbsp;=&nbsp;${escapeHtml(formatNumber(value))}`)
    .join(", ");
}

function spread({ min, median, max }: { min?: number; median?: number; max?: number }): string {
  if (min === undefined || median === undefined || max === undefined) return "—";
  return escapeHtml(`${formatNumber(min)} / ${formatNumber(median)} / ${formatNumber(max)}`);
}

function measureLink(section: ReportSection, measureId: string): string {
  const number = runNumber(section, measureId);
  return link(`#${measureAnchor(measureId)}`, section.kind === "demonstration" ? `m${number}` : `run ${number}`);
}

function idsLinks(section: ReportSection, ids: readonly string[]): string {
  return ids.length === 0 ? "—" : ids.map((id) => measureLink(section, id)).join(" ");
}

export type { ToolProfile };
