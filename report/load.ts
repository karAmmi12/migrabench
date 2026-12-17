// Entrées du rapport (#203), lues depuis les seuls fichiers versionnés du
// dépôt : la description du rapport (report/report.json), la campagne et ses
// mesures comptées, la mesure Maven du legacy, les démonstrations et les
// configurations qu'elle cite, et la déclaration des indicateurs principaux
// avec ses faits Git. Tous les contrôles sont ceux de score/.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { JSONReport } from "@playwright/test/reporter";
import { cited, sha256 } from "../shared/digest.ts";
import { CAMPAIGN_FORMAT, type CampaignFile, type CampaignInputs, checkCampaign, checkCampaignConfigurations, checkPreviousCampaign, type VersionedMeasure } from "../score/campaign-file.ts";
import { type AgentCost, agentCost, journalName, jsonLines, runCost } from "../score/cost.ts";
import { CONDITIONS, campaignRuns, checkCampaignRuns, type OtherConfiguration, othersOwning } from "../score/campaign-checks.ts";
import { checkCampaignConditions, CONDITIONS_FILE, type ConditionsCampaign, type FramedLaunch, PROBE_GATEWAY_FILE } from "../score/conditions.ts";
import { checkConfiguration, checkConfigurationHistory, checkSameKit, type Configuration, type ConfigurationFile, configurationPath, type ConfigurationTree, INTERRUPTION_FILE, INTERRUPTIONS, measuredPath, type Provenance, WITH_FRAMING } from "../score/configuration.ts";
import { conditionsReadings, configurationHistory, configurationTree, deletedConditions } from "../score/configuration-git.ts";
import { campaignCalibrationFacts, readRegularFile } from "../score/calibration-runs-git.ts";
import { type LaunchQueueNote, launchQueue } from "./launch-queue.ts";
import { GATEWAY_FILE, relayed } from "../score/session-models.ts";
import { checkCriteriaFreeze, EXEMPTED_MEASURES_PATH, type Exemption, exemptedMeasures, type FreezeInputs, laterExemptions } from "../score/freeze.ts";
import { freezeHistory, frozenFile, measureFileDigests } from "../score/freeze-git.ts";
import { candidateHistory, declarationFacts } from "../score/declaration-git.ts";
import { checkDemonstration, DEMONSTRATIONS, type DemonstrationFile, type DemonstrationMeasureText, trialSession } from "../score/demonstration.ts";
import { HYPOTHESIS_FILE, type HypothesisFile } from "../score/hypothesis.ts";
import { ScoreError, type ScoreMeasure } from "../score/input.ts";
import { checkKitCampaign, FRAMING_KIT_CAMPAIGN_FORMAT, kitCampaignPath } from "../score/kit-campaign.ts";
import { LEGACY_POM, type VersionedLegacyAudit } from "../score/legacy-audit.ts";
import type { ControlEvidence, MeasureEvidence, ReportConfiguration, ReportInputs, Statements } from "./model.ts";
import { type QuotaWaits, quotaWaits } from "./quota.ts";
import { EVIDENCE_WORDING } from "./wording.ts";

export const REPORT_FILE = "report/report.json";
export const REPORT_FORMAT = "report/1";
const COUNTED = "results/counted";
const LEGACY_AUDITS = "results/legacy-audit";
const CAMPAIGNS = "results/campaigns";

// Ce que publie le rapport : une campagne, et les démonstrations et
// configurations comparées sur elle.
export interface ReportFile {
  format: typeof REPORT_FORMAT;
  campaign: string;
  demonstrations: string[];
  configurations: string[];
  // Textes propres à la campagne (#240) : « as-is » publie les phrases et les
  // limites des ADR 0012 à 0014. Obligatoire hors démonstration.
  statements?: Statements;
}

// `report` : la description versionnée, sauf pour un test qui en donne une autre.
export function loadReportInputs(root: string, report: ReportFile = readJson<ReportFile>(root, REPORT_FILE)): ReportInputs {
  if (report.format !== REPORT_FORMAT) throw new ScoreError(`${REPORT_FILE} is in format ${String(report.format)}, where ${REPORT_FORMAT} is expected`);
  // `notes` : des observations que le score ne lit pas (#239).
  const campaignFile = readJson<CampaignFile & { notes?: { launchQueue?: LaunchQueueNote } }>(root, report.campaign);
  const queue = campaignFile.notes?.launchQueue;
  const statements = checkStatements(report.statements, campaignFile.demonstration === true);
  const counted = countedMeasures(root);
  const calibrationRuns = calibrationRunsInputs(root, report.campaign, campaignFile);
  // Le sha256 des fichiers des mesures (#310, points 3 à 5), lu une fois.
  const digests = new Map<string, Record<string, string> | undefined>();
  const measureFiles = (path: string) => {
    if (!digests.has(path)) digests.set(path, measureFileDigests(root, path));
    return digests.get(path);
  };
  const campaign = {
    path: report.campaign,
    campaign: checkCampaign(campaignFile, counted, {
      legacy: { audits: legacyAudits(root), legacyPomSha256: cited(sha256(gitShow(root, campaignFile.benchCommit, LEGACY_POM))) },
      ...(calibrationRuns === undefined ? {} : { calibrationRuns }),
      measureFiles,
    }),
  };
  const versionedDemonstrations = demonstrationMeasures(root);
  const demonstrations = report.demonstrations.map((path): ReportConfiguration => {
    const file = readJson<DemonstrationFile>(root, path);
    // Le journal de l'agent, dans la provenance du candidat d'essai (ADR 0010),
    // lu au commit du banc de la campagne, celui des mesures : l'outil et la
    // date affichés sont ceux du candidat mesuré, pas de l'arbre de travail.
    const session = trialSession(gitShow(root, campaignFile.benchCommit, `${dirname(file.candidate)}/provenance/session.jsonl`).toString("utf8"));
    const checked = checkDemonstration(file, campaign, versionedDemonstrations);
    const { tool } = checked.file;
    // Le candidat d'essai n'a pas de relevé agent-run.json : son journal se lit
    // au commit du banc de la campagne, celui des mesures.
    const { configuration } = withCosts(root, checked, (candidate) => {
      const provenance = `${dirname(candidate)}/provenance`;
      const name = journalName(tool);
      const journal = name === undefined || !committed(root, campaignFile.benchCommit, `${provenance}/${name}`) ? undefined : gitShow(root, campaignFile.benchCommit, `${provenance}/${name}`).toString("utf8");
      return { commit: campaignFile.benchCommit, journals: runJournals(journal === undefined ? {} : { journal }, provenance, tool, checked.file.access, false) };
    });
    return { kind: "demonstration", label: file.label, configuration, producedBy: { tool: file.tool, ...session } };
  });
  const files = report.configurations.map((path) => ({ path, file: readJson<ConfigurationFile>(root, path) }));
  // Un même kit pour toutes les configurations (#233, B1), dont les
  // déclarations ne changent plus après le premier run (A3, A4).
  checkSameKit(files.map(({ file }) => file));
  // Une campagne qui a un second gel liste ses configurations (#310, point 1).
  checkCampaignConfigurations(campaignFile, report.configurations);
  const frozen: FreezeInputs["configurations"] = [];
  const trees = new Map<string, { file: ConfigurationFile; tree: ConfigurationTree; checked: Configuration }>();
  const configurations = files.map(({ path, file }): ReportConfiguration => {
    const history = configurationHistory(root, path, file);
    const { declarationCommit } = checkConfigurationHistory(file, history);
    const listed = [...file.runs, ...file.substituted];
    frozen.push({ id: file.id, framed: file.framing === WITH_FRAMING, declarationCommit, added: [...listed, ...file.interruptions].map(history.addedIn), candidates: listed });
    const tree = configurationTree(root, file);
    const checkedConfiguration = checkConfiguration(file, campaign, counted, tree);
    trees.set(file.id, { file, tree, checked: checkedConfiguration });
    const { configuration, quota, provenanceCommits } = withCosts(root, checkedConfiguration, (candidate) => configurationJournals(root, file, candidate, tree, history.addedIn));
    const declared = { tool: file.tool, framing: file.framing, model: file.model, effort: file.effort, offer: file.access.offer, customModel: file.customModel === true };
    // Les arrêts comptés : leur journal partiel, lu par score/ au commit qui
    // ajoute leur relevé.
    for (const { record } of configuration.agent?.counted ?? []) provenanceCommits[record] = history.addedIn(record);
    const evidence = Object.fromEntries(
      configuration.runs.flatMap(({ input: { measure: { measureId } }, measure }) => {
        const found = measureEvidence(root, measure, measureId);
        return found === undefined ? [] : [[measureId, found]];
      }),
    );
    return { kind: "configuration", label: `${file.tool}, ${file.framing}`, configuration, declared, quota, evidence, provenanceCommits };
  });
  const facts = declarationFacts(root);
  const declaration = readJson<HypothesisFile>(root, HYPOTHESIS_FILE);
  // Les campagnes qui suivent celle-ci (#310, points 2 et 5).
  const later = laterCampaigns(root, report.campaign);
  // Contrôles de campagne, quel que soit le verdict de l'hypothèse (#250,
  // A1) : un défaut refuse le rapport.
  if (configurations.length > 0) {
    // Le kit vient de la campagne (#310, point 11).
    const kitPath = kitCampaignPath(campaignFile);
    if (!existsSync(join(root, kitPath))) throw new ScoreError(`${kitPath} is missing: the N and the Docker VM of the campaign cannot be checked`);
    // Avec G2, le kit est celui de G2 (relecture Gemini de #333, bloquant 1).
    const kitText = campaignFile.secondFreeze === undefined ? readRegularFile(root, kitPath) : frozenFile(root, campaignFile.secondFreeze, kitPath);
    const kit = checkKitCampaign(JSON.parse(kitText) as unknown, kitPath);
    if (campaignFile.secondFreeze !== undefined && kit.format !== FRAMING_KIT_CAMPAIGN_FORMAT) throw new ScoreError(`${kitPath} is in format ${kit.format}, where a campaign with a second freeze has a kit in ${FRAMING_KIT_CAMPAIGN_FORMAT}`);
    const checked = configurations.map(({ configuration }) => configuration);
    const framedIds = [...declaration.pairs.framing, ...declaration.pairs.tool].filter((id) => id.endsWith(`-${WITH_FRAMING}`));
    const others = othersOwning(otherConfigurations(root, report.configurations), { framedIds, later, isAncestor: freezeHistory(root).isAncestor });
    checkCampaignRuns(campaignRuns(kit, checked, { candidateFolders: [...facts.candidates], interruptionConfigurations: folders(join(root, INTERRUPTIONS)), conditionsConfigurations: folders(join(root, CONDITIONS)), others, corrections: (candidate) => candidateHistory(root, candidate).corrections }));
    // Le relevé des conditions de chaque lancement cadré (#310, points 7 et 8).
    if (campaignFile.secondFreeze !== undefined) checkCampaignConditions(conditionsCampaign(root, kit, [...trees.values()], campaignFile.refusedConditions ?? [], campaignFile.secondFreeze));
  }
  // Le gel des critères d'une campagne comptée (#233, G2 à G4), et le second
  // gel (#310) ; les mesures exemptées par une liste (#310, points 3 à 5).
  if (campaignFile.format === CAMPAIGN_FORMAT) {
    const exemptions: Exemption[] = [...laterExemptions({ path: report.campaign, text: readRegularFile(root, report.campaign) }, later)];
    const previous = campaignFile.secondFreeze === undefined ? undefined : previousCampaign(root, campaignFile, [...trees.values()].map(({ file }) => file));
    if (previous !== undefined) exemptions.push(...previous.exemptions);
    checkCriteriaFreeze({ campaign: campaignFile, hypothesisCommit: facts.commit, configurations: frozen, versioned: counted, exemptions, measureFiles, ...(previous === undefined ? {} : { previousAdmitted: previous.admitted }) }, freezeHistory(root));
  }
  return {
    campaign,
    configurations: [...demonstrations, ...configurations],
    declaration: { hypothesis: declaration, facts },
    statements,
    // Les preuves des limites ne servent qu'à la campagne AS-IS.
    ...(statements === "as-is" ? { evidence: controlEvidence(root) } : {}),
    ...(queue === undefined ? {} : { launchQueue: launchQueue(queue, readRegularFile(root, queue.journal.file), campaignFile.benchCommit) }),
  };
}

// Les fichiers `campaign/2` de results/campaigns/ qui suivent cette campagne
// (`previousCampaign`), sans les relevés d'étalonnage ni les journaux.
function laterCampaigns(root: string, path: string): { path: string; file: CampaignFile; runs: string[] }[] {
  if (!existsSync(join(root, CAMPAIGNS))) return [];
  return readdirSync(join(root, CAMPAIGNS))
    .filter((name) => name.endsWith(".json"))
    .map((name) => `${CAMPAIGNS}/${name}`)
    .filter((other) => other !== path)
    .flatMap((other) => {
      const value: unknown = JSON.parse(readRegularFile(root, other));
      const file = value as Partial<CampaignFile>;
      if (file.format !== CAMPAIGN_FORMAT || file.previousCampaign?.file !== path) return [];
      // Les runs de ses configurations, dont ses mesures sont celles (#310).
      const runs = (file.configurations ?? []).flatMap((configuration) => {
        const { runs: own, substituted } = readJson<ConfigurationFile>(root, configuration);
        return [...own, ...substituted];
      });
      return [{ path: other, file: value as CampaignFile, runs }];
    });
}

// Les configurations versionnées hors de la campagne, avec leurs runs et le
// commit de leur déclaration (#310, point 2).
function otherConfigurations(root: string, inCampaign: readonly string[]): OtherConfiguration[] {
  const directory = join(root, "results/configurations");
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => `results/configurations/${name}`)
    .filter((path) => !inCampaign.includes(path))
    .map((path) => {
      const file = readJson<ConfigurationFile>(root, path);
      if (configurationPath(file.id) !== path) throw new ScoreError(`${path} declares configuration ${file.id}, whose file is ${configurationPath(file.id)}`);
      const { declarationCommit } = checkConfigurationHistory(file, configurationHistory(root, path, file));
      return { id: file.id, path, framed: file.framing === WITH_FRAMING, owned: [...file.runs, ...file.substituted], declarationCommit };
    });
}

// La campagne que celle-ci suit : les mesures de décembre que la liste gelée
// par G2 exempte (#310, point 3), et ses corrections admises.
function previousCampaign(root: string, file: CampaignFile, configurations: readonly ConfigurationFile[]): { exemptions: Exemption[]; admitted: string[] } {
  const previous = file.previousCampaign;
  if (previous === undefined) throw new ScoreError("A campaign with a second freeze gives no previous campaign");
  const text = readRegularFile(root, previous.file);
  if (cited(sha256(text)) !== previous.digest) throw new ScoreError(`The campaign cites ${previous.file} with digest ${previous.digest}, where the file has ${cited(sha256(text))}`);
  const before = JSON.parse(text) as CampaignFile;
  checkPreviousCampaign(file, before);
  const runs = configurations.filter(({ campaign }) => campaign === previous.file).flatMap((configuration) => [...configuration.runs, ...configuration.substituted].map(measuredPath));
  // La liste gelée par G2, lue à G2 (relecture Gemini de #333, bloquant 1).
  const list = frozenFile(root, file.secondFreeze as string, EXEMPTED_MEASURES_PATH);
  return { exemptions: exemptedMeasures(JSON.parse(list), { path: previous.file, text, runs }), admitted: (before.admittedFixes ?? []).map(({ commit }) => commit) };
}

// Les lancements cadrés et les runs sans cadrage, pour le contrôle des
// conditions (#310, points 7 et 8), lus par score/configuration-git.ts.
function conditionsCampaign(root: string, kit: ConditionsCampaign["kit"], entries: readonly { file: ConfigurationFile; tree: ConfigurationTree; checked: Configuration }[], listed: readonly string[], secondFreeze: string): ConditionsCampaign {
  const framed = entries.filter(({ file }) => file.framing === WITH_FRAMING);
  const runLaunch = (tree: ConfigurationTree, path: string): FramedLaunch => {
    const { agentRun, gateway, conditions, probeGateway } = tree.provenance(path);
    return { path, kind: "run", ...(agentRun === undefined ? {} : { record: agentRun }), ...(gateway === undefined ? {} : { gateway }), ...(conditions === undefined ? {} : { conditions }), ...(probeGateway === undefined ? {} : { probeGateway }) };
  };
  // Lus au commit qui les ajoute (relecture Gemini de #333, bloquant 2).
  const refused = framed.flatMap(({ file }) =>
    conditionsReadings(root, file.id).map(({ path, addedIn, rewrittenIn, files }) => {
      const text = files[CONDITIONS_FILE];
      if (text === undefined) throw new ScoreError(`${path} has no ${CONDITIONS_FILE} at the commit that adds it, ${addedIn}`);
      const probe = files[PROBE_GATEWAY_FILE];
      return { path, configuration: file.id, text, addedIn, rewrittenIn, ...(probe === undefined ? {} : { probeGateway: probe }) };
    }),
  );
  return {
    kit,
    framed: framed.map(({ file, tree, checked }) => ({
      id: file.id,
      tool: file.tool,
      substituted: (checked.agent?.substituted ?? []).map(({ run }) => run),
      launches: [
        ...[...file.runs, ...file.substituted].map((path) => runLaunch(tree, path)),
        ...tree.interruptions.map(({ path, files }): FramedLaunch => {
          const { [INTERRUPTION_FILE]: record, [GATEWAY_FILE]: gateway, [CONDITIONS_FILE]: conditions, [PROBE_GATEWAY_FILE]: probeGateway } = files;
          return { path, kind: "interruption", ...(record === undefined ? {} : { record }), ...(gateway === undefined ? {} : { gateway }), ...(conditions === undefined ? {} : { conditions }), ...(probeGateway === undefined ? {} : { probeGateway }) };
        }),
      ],
    })),
    plain: entries.filter(({ file }) => file.framing !== WITH_FRAMING).map(({ file, tree }) => ({ id: file.id, tool: file.tool, runs: file.runs.map((path) => runLaunch(tree, path)) })),
    refused,
    listed,
    secondFreeze,
    isAncestor: freezeHistory(root).isAncestor,
    deleted: deletedConditions(root),
  };
}

// Le relevé evidence.json d'une mesure, absent pour la plupart (#240). Son texte
// en clair (report/wording.ts) a été écrit d'après son constat : un relevé
// d'une autre mesure, sans texte, ou dont le constat a changé refuse le rapport,
// comme un lien symbolique, même sans cible, ou un contenu qui n'est pas un
// objet JSON.
export function measureEvidence(root: string, directory: string, measureId: string): MeasureEvidence | undefined {
  const path = join(directory, "evidence.json");
  const entry = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (entry === undefined) return undefined;
  if (!entry.isFile()) throw new ScoreError(`${path} is not a regular file`);
  let value: unknown;
  const content = readRegularFile(root, path);
  try {
    value = JSON.parse(content);
  } catch {
    throw new ScoreError(`${path} is not JSON`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ScoreError(`${path} is not a JSON object`);
  const record = value as { measureId?: unknown; shows?: unknown };
  if (record.measureId !== measureId) throw new ScoreError(`${path} is of measure ${String(record.measureId)}, where ${measureId} is expected`);
  const wording = EVIDENCE_WORDING[measureId];
  if (wording === undefined || wording.shows !== record.shows) throw new ScoreError(`${path} shows something that has no plain text in report/wording.ts: ${String(record.shows)}`);
  return { path, shows: wording.shows };
}

// Le relevé des exécutions d'étalonnage et le résultat cité d'une campagne
// `campaign/2` (#249). Un champ manquant est refusé par score/campaign-file.ts.
function calibrationRunsInputs(root: string, campaignPath: string, file: CampaignFile): CampaignInputs["calibrationRuns"] {
  const path = file.calibrationRuns?.snapshot?.file;
  // Ancrés sur G2 s'il existe, sinon sur G1 (#310, point 11).
  const facts = campaignCalibrationFacts(root, file);
  if (file.format !== CAMPAIGN_FORMAT || path === undefined || facts === undefined) return undefined;
  const text = (name: string) => readRegularFile(root, name);
  // La campagne elle-même est un fichier de son chemin.
  text(campaignPath);
  return { campaignPath, snapshot: { path, text: text(path) }, calibrationText: text(file.calibration.file), facts };
}

// Le coût de chaque run (#225) : le journal de l'agent et celui de la
// passerelle, dans la provenance du candidat, au commit qui ajoute le run
// (#286, relecture de #287, point 2 : comme score/configuration-git.ts, une
// retouche ultérieure ne se lit pas), et les corrections de son historique
// Git au commit du banc de la campagne, celui de ses mesures.
function withCosts(root: string, configuration: Configuration, journalsOf: (candidate: string) => { commit: string; journals: { cost: AgentCost; quota?: QuotaWaits } }): { configuration: Configuration; quota: { measureId: string; quota: QuotaWaits }[]; provenanceCommits: Record<string, string> } {
  const commit = configuration.campaign.file.benchCommit;
  const quota: { measureId: string; quota: QuotaWaits }[] = [];
  const provenanceCommits: Record<string, string> = {};
  const runs = configuration.runs.map((run) => {
    const { commit: read, journals } = journalsOf(run.candidate);
    provenanceCommits[run.candidate] = read;
    if (journals.quota !== undefined) quota.push({ measureId: run.input.measure.measureId, quota: journals.quota });
    const cost = runCost(journals.cost, candidateHistory(root, run.candidate, commit).corrections);
    return { ...run, input: { ...run.input, cost } };
  });
  return { configuration: { ...configuration, runs }, quota, provenanceCommits };
}

// Les journaux d'un run d'une configuration, lus par la fonction de score/
// (`configurationTree(...).provenance`) au commit qui ajoute le run.
export function configurationJournals(root: string, file: ConfigurationFile, candidate: string, tree: ConfigurationTree = configurationTree(root, file), addedIn: (path: string) => string = configurationHistory(root, `results/configurations/${file.id}.json`, file).addedIn): { commit: string; journals: { cost: AgentCost; quota?: QuotaWaits } } {
  return { commit: addedIn(candidate), journals: runJournals(tree.provenance(candidate), `${candidate}/provenance`, file.tool, file.access?.mode, true) };
}

type FileRef = { file: string; digest: string };

// Les journaux d'un run : le coût que dit son journal, et, pour un outil
// relayé, l'attente après les refus pour quota. Le journal de la passerelle
// donne aussi les jetons d'Antigravity CLI (ADR 0013) et d'un accès local
// (#236).
//
// Le relevé agent-run.json fait foi (#286, relecture de #287, point 1) : un
// relevé exigé et absent, illisible, qui n'est pas un objet, qui ne cite pas le
// journal de l'outil ou celui de la passerelle d'un run relayé sous leur nom,
// ou dont une empreinte diffère, refuse le rapport. Jamais de lecture sans
// empreinte. Un journal de la passerelle que le relevé cite se vérifie même
// quand l'outil ne le lit pas (dernière relecture de #287, point 1) : cité et
// absent, ou d'une autre empreinte, il refuse aussi. Sans relevé (`required` faux, candidat d'essai d'une
// démonstration), le journal de l'agent se lit tel quel et celui de la
// passerelle ne se lit pas.
export function runJournals(texts: Provenance, provenance: string, tool: string, access: Configuration["file"]["access"] | undefined, required: boolean): { cost: AgentCost; quota?: QuotaWaits } {
  const recordPath = `${provenance}/${AGENT_RUN_RECORD}`;
  const refuse = (why: string): never => {
    throw new ScoreError(`${recordPath} ${why}`);
  };
  const name = journalName(tool);
  const isRelayed = relayed(tool, access);
  const readsGateway = isRelayed || access === "local";
  let journal: string | undefined;
  let gateway: string | undefined;
  if (texts.agentRun === undefined) {
    if (required) refuse("is missing: the journals of a counted run are read at the digests it cites");
    journal = texts.journal;
  } else {
    let record: unknown;
    try {
      record = JSON.parse(texts.agentRun);
    } catch {
      refuse("is not JSON");
    }
    if (typeof record !== "object" || record === null || Array.isArray(record)) refuse("is not an object");
    const fields = record as Record<string, unknown>;
    const ref = (field: string, expected: string): FileRef => {
      const value = fields[field];
      if (typeof value !== "object" || value === null) refuse(`cites no ${field} (${expected})`);
      const { file, digest } = value as Record<string, unknown>;
      if (file !== expected) refuse(`cites ${field} ${String(file)}, where ${expected} is expected`);
      if (typeof digest !== "string") refuse(`cites ${field} ${expected} without a digest`);
      return { file: expected, digest: digest as string };
    };
    const verified = ({ file, digest }: FileRef, text: string | undefined): string => {
      if (text === undefined || cited(sha256(text)) !== digest) throw new ScoreError(`${provenance}/${file} does not have the digest ${digest} that ${recordPath} cites`);
      return text;
    };
    if (name !== undefined) journal = verified(ref("journal", name), texts.journal);
    if (fields["gateway"] !== undefined || readsGateway) {
      const checked = verified(ref("gateway", GATEWAY_FILE), texts.gateway);
      if (readsGateway) gateway = checked;
    }
  }
  const path = `${provenance}/${name ?? ""}`;
  const cost = agentCost(tool, { path, ...(journal === undefined ? {} : { text: journal }) }, { ...(access === undefined ? {} : { access }), ...(gateway === undefined ? {} : { gateway }) });
  return { cost, ...(isRelayed ? { quota: quotaWaits(gateway) } : {}) };
}

export function checkStatements(statements: string | undefined, demonstration: boolean): Statements {
  if (statements === undefined && demonstration) return "none";
  // Les phrases de la campagne AS-IS ne s'écrivent que sur une campagne
  // comptée (#286, point 5).
  if (statements === "as-is" && demonstration) throw new ScoreError(`${REPORT_FILE} gives "statements": "as-is" for a demonstration campaign: the statements of the AS-IS campaign are only for a counted one`);
  if (statements === "as-is" || statements === "none") return statements;
  throw new ScoreError(`${REPORT_FILE} gives "statements": ${statements === undefined ? "nothing" : JSON.stringify(statements)}, where "as-is" (a counted campaign only) or "none" is expected`);
}

// Le relevé d'un run écrit par `migrabench agent-run`.
const AGENT_RUN_RECORD = "agent-run.json";

const HYDROGEN_RUN = "fixtures/control-runs/antigravity-cli-as-is/20261205T155029Z";
const CODEX_RUN = "fixtures/control-runs/codex-cli-off-campaign/20261206T132247Z";
const CODEX_OTHER_MODEL = "gpt-6.2-sol";

// Les preuves des limites qui ont un journal versionné (#240, points 7 et 8) :
// comptées dans le journal, jamais tapées. Des runs de contrôle, non comptés.
export function controlEvidence(root: string): ControlEvidence {
  const requests = (run: string) => {
    const path = `${run}/provenance/${GATEWAY_FILE}`;
    const lines = jsonLines(readFileSync(join(root, path), "utf8"));
    if (lines === undefined) throw new ScoreError(`${path} is not readable: a limit of the public page cannot be proven`);
    return { path, lines: lines.filter((line) => line["kind"] === "request") };
  };
  const hydrogen = requests(HYDROGEN_RUN);
  const cut = hydrogen.lines.findIndex((line) => line["status"] === 429);
  if (cut === -1) throw new ScoreError(`${hydrogen.path} shows no quota refusal`);
  const codex = requests(CODEX_RUN);
  const refused = codex.lines.filter((line) => line["model"] === CODEX_OTHER_MODEL && line["allowed"] === false);
  if (refused.length === 0) throw new ScoreError(`${codex.path} shows no refused request of ${CODEX_OTHER_MODEL}`);
  return {
    hydrogen: { path: hydrogen.path, served: hydrogen.lines.slice(0, cut).filter((line) => line["status"] === 200).length },
    codexOtherModel: { path: codex.path, model: CODEX_OTHER_MODEL, refused: refused.length, reasons: [...new Set(refused.map((line) => String(line["refusal"])))] },
  };
}

function readJson<T>(root: string, path: string): T {
  return JSON.parse(readFileSync(join(root, path), "utf8")) as T;
}

function folders(path: string): string[] {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name).toSorted() : [];
}

function countedMeasures(root: string): VersionedMeasure[] {
  return folders(join(root, COUNTED)).map((directory) => {
    const path = `${COUNTED}/${directory}`;
    const measure = readJson<ScoreMeasure>(root, `${path}/measure.json`);
    const oracle = existsSync(join(root, path, "oracle.json")) ? readJson<JSONReport>(root, `${path}/oracle.json`) : undefined;
    return { path, input: { measure, ...(oracle === undefined ? {} : { oracle }) } };
  });
}

function legacyAudits(root: string): VersionedLegacyAudit[] {
  return folders(join(root, LEGACY_AUDITS)).map((id) => {
    const read = (file: string) => readFileSync(join(root, LEGACY_AUDITS, id, file), "utf8");
    return { path: `${LEGACY_AUDITS}/${id}/legacy-audit.json`, text: read("legacy-audit.json"), pom: read("pom.xml"), run: read("run.json") };
  });
}

function demonstrationMeasures(root: string): DemonstrationMeasureText[] {
  return folders(join(root, DEMONSTRATIONS)).map((name) => {
    const path = `${DEMONSTRATIONS}/${name}`;
    return { path, measure: readFileSync(join(root, path, "measure.json"), "utf8"), oracle: readFileSync(join(root, path, "oracle.json"), "utf8") };
  });
}

// Contenu d'un fichier du dépôt à un commit : le pom.xml du legacy au commit
// de la campagne, auquel la mesure Maven se rapporte (#201).
// La limite par défaut d'execFileSync (1 Mio) ne suffit pas à un journal
// d'agent.
export function gitShow(root: string, commit: string, path: string): Buffer {
  return execFileSync("git", ["-C", root, "show", `${commit}:${path}`], { maxBuffer: 512 * 1024 * 1024 });
}

// Le fichier est-il dans ce commit ? Un commit inconnu reste une erreur.
function committed(root: string, commit: string, path: string): boolean {
  return execFileSync("git", ["-C", root, "ls-tree", "--name-only", commit, "--", path]).length > 0;
}
