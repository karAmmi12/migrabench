// Configuration d'un outil (spec de l'étape 5, « Profil d'outil et
// hypothèse », ADR 0011 ; revue de conception de #202, points A1 et A2). Un
// fichier versionné de results/configurations/ nomme l'outil, le cadrage et
// la campagne, et liste chaque run lancé : N est le nombre de runs comptés,
// jamais le nombre de mesures trouvées. Un run qu'on oublierait de lister
// disparaîtrait du dénominateur : le score refuse une configuration qui omet
// un dossier de son répertoire de runs.
//
// Un run est représenté par la première mesure comptée non invalide de son
// candidat dans la campagne ; les mesures invalides qui la précèdent sont
// comptées à part, comme remesures dues au banc. Une seconde mesure non
// invalide permettrait de choisir sa mesure : refusée.
//
// `configuration/2` (spec de l'étape 6, « Configuration `configuration/2` » et
// « `migrabench agent-run` » ; revue de conception de #233, validée par Karim
// le 04/12) déclare aussi le modèle, les modèles annexes permis, l'effort,
// le mode d'accès et les empreintes du kit, et le score les confronte aux
// relevés d'agent-run :
//
// - B2 : chaque run porte dans sa provenance le relevé d'agent-run
//   (`agent-run/1`), dont le kit doit être celui de la configuration ;
// - C1, C5 : le modèle du run se lit dans son journal (score/session-models.ts).
//   Un run substitué sort de N et se liste dans `substituted` ; le score
//   refuse un run de N substitué, et un run « substitué » qui ne l'est pas ;
// - D1, D2 : un run interrompu n'a pas de sortie brute ; agent-run écrit son
//   relevé (`interruption/1`) sous results/interruptions/<configuration>/.
//   La première interruption, dans l'ordre des heures, est relancée hors de
//   N ; chaque interruption suivante compte dans N, run non complet ;
// - C7 : une interruption dont le journal partiel montre un autre modèle est
//   une substitution, et ne consomme pas la relance ;
// - C8 (corrigé) : une panne du banc pendant un run, détectée par agent-run,
//   porte son motif, d'une liste fermée, et la sortie de son diagnostic ;
// - #236 : un accès local déclare le modèle servi (empreinte, contexte,
//   mémoire disponible exigée) ; chaque relevé cite le serveur de modèle et
//   le journal de la passerelle du banc, qui fait foi pour le modèle : un
//   autre modèle servi y est une faute du banc, jamais une substitution ;
// - #236, D4 : la durée comparée entre outils est celle que mesure le banc ;
// - #256 : la passerelle fait foi de la même façon pour un outil au relais,
//   où la réponse du fournisseur peut faire une substitution.
//
// `framingKit` (spec 07, « Le kit de cadrage » ; revue de conception de #310,
// point 10, changé par Karim le 16/12) : une configuration cadrée déclare les
// empreintes de ses deux skills, de la notice et de la pile fournie. Champ
// déclaré ; le score les recalcule depuis les fichiers versionnés, et chaque
// relevé de lancement les répète.
//
// Fonctions pures, sur des fichiers déjà lus.
import { cited, sha256 } from "../shared/digest.ts";
import type { Campaign, VersionedMeasure } from "./campaign-file.ts";
import { ScoreError, type ScoreInput } from "./input.ts";
import { benchCommit } from "./profile.ts";
import { type LaunchConditions, launchConditions } from "./kit-campaign.ts";
import { type FramingUsage, memoryUsage, skillsUsage, STACK_LOGS, stackLoss, stackUsage } from "./framing-usage.ts";
import type { GatewayCalls } from "./gateway-models.ts";
import { GATEWAY_FILE, relayed, ROLLOUT_FILE, TOOL_LOG_FILE, type SessionContext, type SessionModels, type Substitution, sessionModels, sessionStart, substitution } from "./session-models.ts";

export const CONFIGURATION_FORMAT = "configuration/2";
// Le cadrage d'une configuration cadrée (score/hypothesis.json).
export const WITH_FRAMING = "with-framing";
export const CANDIDATES = "candidates/";
export const CONFIGURATIONS = "results/configurations/";

// Le fichier d'une configuration, d'après son identifiant.
export function configurationPath(id: string): string {
  return `${CONFIGURATIONS}${id}.json`;
}
export const AGENT_RUN_FORMAT = "agent-run/1";
// Relevé d'agent-run, dans le dossier d'un run.
export const AGENT_RUN_FILE = "provenance/agent-run.json";
// Fichier d'un skill que l'agent lit.
export const SKILL_FILE = "SKILL.md";
export const INTERRUPTION_FORMAT = "interruption/1";
export const INTERRUPTIONS = "results/interruptions/";
export const INTERRUPTION_FILE = "interruption.json";
// Dossier du candidat mesuré dans le dossier d'un run (#234) : le run porte
// aussi sa provenance, que la mesure ne doit jamais emporter avec le candidat.
export const MEASURED_FOLDER = "candidate";
// Pannes du banc qu'agent-run détecte lui-même pendant un run (spec de
// l'étape 6 : « verrou, Docker ») : le démon Docker sans réponse dans son
// délai (#118), et le verrou du banc perdu. Revue de conception de #234,
// validée par Karim le 04/12 : la session de l'agent jamais ouverte (C2), un
// accès relevé dans le journal autre que celui déclaré (A4, C2), et la limite
// d'usage atteinte avant la première réponse du modèle (C3). Aucune ne peut
// venir de ce que l'agent produit : elles précèdent toute réponse du modèle,
// ou se lisent dans ce que l'outil écrit de lui-même.
//
// #236 : le serveur de modèle local muet avant toute réponse (C2) ou tombé
// après (C3, à condition de son journal et de la mémoire relevée), et la
// passerelle du banc perdue (C4).
export const BENCH_FAILURE_REASONS = ["docker-unresponsive", "bench-lock-lost", "session-not-started", "access-mismatch", "usage-limit-before-start", "model-server-unavailable", "model-server-lost", "gateway-lost"] as const;
export type BenchFailureReason = (typeof BENCH_FAILURE_REASONS)[number];
// Un seul budget de relance (spec de l'étape 6, décision de Karim du 04/12,
// #250) : les interruptions et ces pannes, survenues pendant l'agent,
// partagent au plus une relance hors de N par configuration. L'agent a
// tourné : sa sortie pouvait être lue, et la panne ne doit pas servir de tri.
// `access-mismatch` en est (B1 de la revue de #250).
export const BUDGET_BENCH_FAILURES: readonly BenchFailureReason[] = ["docker-unresponsive", "bench-lock-lost", "access-mismatch", "model-server-lost", "gateway-lost"];
// Pannes avant le démarrage de l'agent, hors budget : rien à lire encore.
export const BEFORE_AGENT_BENCH_FAILURES: readonly BenchFailureReason[] = ["session-not-started", "usage-limit-before-start", "model-server-unavailable"];
export const ACCESS_MODES = ["subscription", "api-key", "local"] as const;
// Arrêt d'un run compté avant sa fin, autre que le plafond (C3 de #234) : la
// limite d'usage de l'accès atteinte après la première réponse du modèle. Le
// run compte dans N, comme un arrêt au plafond.
// `model-server` (#236) : le serveur de modèle tombé sans que le banc ait pu
// relever son journal : sans diagnostic, le run compte.
export const STOP_CAUSES = ["usage-limit", "model-server"] as const;
export type StopCause = (typeof STOP_CAUSES)[number];

// Chemin mesuré d'un run : son dossier `candidate/`.
export function measuredPath(run: string): string {
  return `${run}/${MEASURED_FOLDER}`;
}

// Chemin relatif de `segments` noms, sans `.` ni `..` ni segment vide.
function isPlainPath(path: string, segments: number): boolean {
  const parts = path.split("/");
  return parts.length === segments && parts.every((part) => part !== "" && part !== "." && part !== "..");
}

// Empreintes sha256 du kit figé (prompts/as-is/).
export interface Kit {
  prompt: string;
  brief: string;
  copyDigest: string;
}

// Empreintes du kit de cadrage : deux skills par leur nom, la notice, la pile
// fournie (sa description, le code qui la construit et la lance, le service
// d'archivage de son contexte, l'identifiant de ses images).
export interface FramingKit {
  skills: Record<string, string>;
  notice: string;
  providedStack: string;
}

// Les fichiers versionnés du kit de cadrage, par leur sha256
// (score/configuration-git.ts les lit).
export interface FramingFiles {
  // Fichiers de chaque skill, chemin relatif à son dossier.
  skills: Record<string, Record<string, string>>;
  // sha256 de la notice, absent si elle manque.
  notice?: string;
  // Fichiers de la pile fournie, chemin relatif à la racine du dépôt.
  providedStack: Record<string, string>;
}

// L'empreinte d'un ensemble de fichiers : le sha256 du JSON des paires
// (chemin, sha256), triées par chemin.
export function treeDigest(files: Readonly<Record<string, string>>): string {
  return cited(sha256(JSON.stringify(Object.entries(files).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))));
}

export function framingKitOf(files: FramingFiles): FramingKit {
  return {
    skills: Object.fromEntries(Object.entries(files.skills).map(([name, tree]) => [name, treeDigest(tree)])),
    notice: files.notice ?? "",
    providedStack: treeDigest(files.providedStack),
  };
}

const sameFramingKit = (a: FramingKit | undefined, b: FramingKit | undefined) => canonical(a) === canonical(b);
function canonical(kit: FramingKit | undefined): string {
  return kit === undefined ? "none" : JSON.stringify([Object.entries(kit.skills).toSorted(([a], [b]) => (a < b ? -1 : 1)), kit.notice, kit.providedStack]);
}

export interface ConfigurationFile {
  format: typeof CONFIGURATION_FORMAT;
  // Identifiant cité par la déclaration des indicateurs (score/hypothesis.json).
  id: string;
  tool: string;
  framing: string;
  // Fichier de campagne, sous results/campaigns/ : absent jusqu'à la phase D.
  campaign?: string;
  // Répertoire des runs, sous candidates/ : chacun de ses dossiers est un run.
  directory: string;
  // Identifiant exact passé à l'outil, et modèles annexes permis, relevés sur
  // le run de contrôle (C1).
  model: string;
  // Au relais (#256) : le nom du modèle dans l'API quand l'outil le nomme
  // autrement (`annexModels` est en noms d'API), et les autres noms que le
  // fournisseur peut donner dans sa réponse.
  apiModel?: string;
  servedModels?: string[];
  // Modèle hors de la liste de l'outil, que l'adaptateur déclare lui-même
  // (G7 de #237, validée par Karim le 05/12 : Gemini 3.5 Flash Lite dans
  // Antigravity CLI). L'outil tourne alors hors de son usage prévu : ses
  // réglages propres à chaque modèle peuvent ne pas s'appliquer.
  customModel?: true;
  annexModels: string[];
  effort: string;
  access: { mode: (typeof ACCESS_MODES)[number]; offer: string };
  // Hors campagne (ADR 0014) : un run de contrôle qui sert à écrire des
  // lecteurs ; ni run compté, ni N, ni plafond, ni comparaison.
  offCampaign?: boolean;
  // Accès local (#236, B4) : le modèle que sert la machine.
  localModel?: LocalModel;
  kit: Kit;
  // Configuration cadrée seulement (#310).
  framingKit?: FramingKit;
  // Runs comptés dans N, chemins de leurs candidats.
  runs: string[];
  // Runs au modèle substitué, hors de N.
  substituted: string[];
  // Dossiers des relevés d'interruption et de panne du banc.
  interruptions: string[];
}

export interface LocalModel {
  // Empreinte du modèle, telle qu'Ollama la donne (`/api/tags`).
  digest: string;
  contextLength: number;
  // Mémoire disponible exigée avant un lancement, sinon refus sans relevé.
  minAvailableMemoryBytes: number;
}

// Serveur de modèle d'un lancement local.
export interface ModelServer {
  version: string;
  digest: string;
  contextLength: number;
  // Mémoire disponible sur la machine, VM de Docker réveillée : après le
  // chargement du modèle, et au plus bas relevé pendant l'agent. Leur écart,
  // plus une marge, donne le seuil `minAvailableMemoryBytes` (ADR 0014).
  memory?: { availableAfterLoadBytes: number; minAvailableDuringRunBytes?: number };
}

interface FileRef {
  file: string;
  digest: string;
}

// Ce qu'un relevé cite à côté du journal de l'outil (#236).
interface Evidence {
  // Pile fournie d'un lancement cadré (#311, #330) : perdue ou non, ses
  // journaux d'accès, et la mémoire. Relu par score/framing-usage.ts, qui
  // n'en suppose pas la forme.
  providedStack?: { lost?: unknown; detail?: unknown; accessLog?: unknown; memory?: unknown };
  gateway?: FileRef;
  rollout?: FileRef;
  toolLog?: FileRef;
  modelServer?: ModelServer;
}

// Ce qu'un profil lit d'une configuration ; une démonstration en donne
// autant (score/demonstration.ts).
export interface ConfigurationIdentity {
  id: string;
  tool: string;
  framing: string;
  // Mode d'accès : un accès local se lit dans le journal de la passerelle.
  access?: (typeof ACCESS_MODES)[number];
  campaign: string;
  directory: string;
  runs: string[];
}

export interface AgentRunRecord extends Evidence {
  format: typeof AGENT_RUN_FORMAT;
  configuration: string;
  run: string;
  kit: Kit;
  framingKit?: FramingKit;
  startedAt: string;
  endedAt: string;
  stoppedAtCeiling: boolean;
  // Absent : le run n'a pas été arrêté par une autre cause que le plafond.
  stoppedBy?: StopCause;
  container?: { memoryBytes: number; pidsLimit: number };
  // VM de Docker du lancement (#250) ; absent avant #250.
  docker?: { vmMemoryBytes: number; desktop: string };
}

export interface InterruptionRecord extends Evidence {
  format: typeof INTERRUPTION_FORMAT;
  configuration: string;
  run: string;
  kit: Kit;
  framingKit?: FramingKit;
  startedAt: string;
  stoppedAt: string;
  cause: "interrupted" | "bench";
  // Signal reçu, pour une interruption.
  signal?: string;
  // Motif et diagnostic, pour une panne du banc (C8).
  bench?: { reason: string; diagnostic: FileRef; modelServer?: { log?: FileRef; memory?: { availableBytes?: number } } };
  // Journal partiel expurgé.
  journal?: { file: string; digest: string };
  container?: { memoryBytes: number; pidsLimit: number };
  docker?: { vmMemoryBytes: number; desktop: string };
}

// Ce que l'appelant lit pour une configuration : les dossiers de son
// répertoire de runs, la provenance de chacun, et les dossiers de relevés
// de results/interruptions/<configuration>/ avec leurs fichiers.
export interface ConfigurationTree {
  candidateDirs: readonly string[];
  // Les fichiers du kit de cadrage, lus pour une configuration cadrée.
  framing?: FramingFiles;
  // Le texte du `SKILL.md` de chaque skill, lu avec ces fichiers (#315).
  skillTexts?: Readonly<Record<string, string>>;
  provenance: (candidate: string) => Provenance;
  interruptions: readonly { path: string; files: Readonly<Record<string, string>> }[];
}

export interface Provenance {
  journal?: string;
  agentRun?: string;
  gateway?: string;
  rollout?: string;
  toolLog?: string;
  // Lancement cadré (#310, score/conditions.ts) : le relevé des conditions et
  // le journal de la passerelle du prompt minimal.
  conditions?: string;
  probeGateway?: string;
  // Journaux d'accès de la pile fournie (#315), par leur nom dans STACK_LOGS.
  stackLogs?: Readonly<Record<string, string>>;
}

// Durées mesurées par le banc (#236, D4) : le lancement, et pour un accès
// local les appels au modèle vus par la passerelle.
export interface BankDurations {
  durationMs?: number;
  modelApiMs?: number;
}

export interface ConfigurationRun {
  candidate: string;
  // Dossier de la mesure qui représente le run, sous results/counted/.
  measure: string;
  input: ScoreInput;
  // Mesures invalides du run, remesurées : comptées à part, jamais retirées.
  remeasured: { measure: string; reason: string }[];
  // Relevés d'agent-run ; absents pour une démonstration.
  agent?: BankDurations & { stoppedAtCeiling: boolean; stoppedBy?: StopCause; effortChecked: boolean; annex: string[]; outputTokens?: { total: number; annex: number }; conditions?: LaunchConditions; calls?: GatewayCalls; witness?: string[]; framingUsage?: FramingUsage };
}

export interface StoppedRun extends BankDurations {
  record: string;
  stoppedAt: string;
  cause: "interrupted" | "bench";
  signal?: string;
  reason?: BenchFailureReason;
  // Limites du conteneur et VM de Docker, quand le relevé les cite (#250).
  conditions?: LaunchConditions;
  // Journal partiel, pour le coût d'un run interrompu compté.
  journal?: { path: string; text: string };
  // Usage du cadrage d'un arrêt cadré (#315).
  framingUsage?: FramingUsage;
}

export interface AgentRuns {
  // Runs et relevés au modèle substitué, hors de N.
  substituted: { run: string; models: string[]; effort?: string }[];
  // Arrêts pendant l'agent (interruptions et pannes du budget), rangés par
  // heure : le premier est relancé, hors de N ; les suivants comptent dans N
  // comme runs non complets, avec leur cause (#250).
  relaunched: StoppedRun[];
  counted: StoppedRun[];
  // Toutes les pannes du banc, avec leur diagnostic.
  benchFailures: (StoppedRun & { reason: BenchFailureReason; diagnostic: string })[];
}

export interface Configuration {
  file: ConfigurationIdentity;
  campaignPath: string;
  campaign: Campaign;
  runs: ConfigurationRun[];
  // Absent pour une démonstration.
  agent?: AgentRuns;
}

// Contrôle une configuration contre sa campagne, les mesures comptées
// versionnées et ce que l'appelant a lu de l'arbre.
export function checkConfiguration(file: ConfigurationFile, campaign: { path: string; campaign: Campaign }, versioned: readonly VersionedMeasure[], tree: ConfigurationTree): Configuration {
  checkDeclaration(file);
  if (file.offCampaign === true) throw new ScoreError(`Configuration ${file.id} is off campaign: it is never scored`);
  if (file.framing === WITH_FRAMING) {
    if (tree.framing === undefined) throw new ScoreError(`Configuration ${file.id} is framed and its framing files are not read`);
    if (!sameFramingKit(file.framingKit, framingKitOf(tree.framing))) throw new ScoreError(`Configuration ${file.id} declares a framing kit that is not the digests of the versioned framing files: ${JSON.stringify(file.framingKit)}, where the files give ${JSON.stringify(framingKitOf(tree.framing))}`);
  }
  for (const [name, text] of Object.entries(tree.skillTexts ?? {})) {
    if (cited(sha256(text)) !== tree.framing?.skills[name]?.[SKILL_FILE]) throw new ScoreError(`Configuration ${file.id}: the text of skill ${name} is not the versioned one`);
  }
  if (file.campaign === undefined) throw new ScoreError(`Configuration ${file.id} names no campaign`);
  // Une configuration nomme sa première campagne ; une campagne qui la
  // reprend la liste (revue de conception de #310, point 1).
  if (file.campaign !== campaign.path && !(campaign.campaign.file.configurations ?? []).includes(configurationPath(file.id))) {
    throw new ScoreError(`The configuration names campaign ${file.campaign}, where ${campaign.path} is given, which does not list it`);
  }
  // Le répertoire est un dossier de candidates/ : un run rangé ailleurs ne
  // compte jamais pour un outil (revue de spec de #202).
  if (!isPlainPath(file.directory, 2) || !file.directory.startsWith(CANDIDATES)) throw new ScoreError(`Directory ${file.directory} is not a folder of ${CANDIDATES}`);
  const prefix = `${file.directory}/`;
  const listed = [...file.runs, ...file.substituted];
  const twice = listed.find((run, index) => listed.indexOf(run) !== index);
  if (twice !== undefined) throw new ScoreError(`The configuration lists run ${twice} twice`);
  for (const run of listed) {
    if (!run.startsWith(prefix) || !isPlainPath(run, 3)) throw new ScoreError(`Run ${run} is not inside ${file.directory}`);
    if (!tree.candidateDirs.includes(run)) throw new ScoreError(`Run ${run} is not a directory of ${file.directory}`);
  }
  const omitted = tree.candidateDirs.filter((dir) => !listed.includes(dir));
  if (omitted.length > 0) throw new ScoreError(`The configuration leaves out ${omitted.join(", ")}`);

  const evidence = new Map(listed.map((candidate) => [candidate, runEvidence(file, candidate, tree.provenance(candidate))]));
  const substituted: AgentRuns["substituted"] = [];
  for (const candidate of file.runs) {
    const found = (evidence.get(candidate) as RunEvidence).substitution;
    if (found.substituted) throw new ScoreError(`Run ${candidate} is counted in N and its journal shows ${describe(found)}: list it as substituted`);
  }
  for (const candidate of file.substituted) {
    const found = (evidence.get(candidate) as RunEvidence).substitution;
    if (!found.substituted) throw new ScoreError(`Run ${candidate} is listed as substituted and its journal shows only the declared models: it would leave N`);
    substituted.push(substitutedRun(candidate, found));
  }

  const commit = campaign.campaign.file.benchCommit;
  const measuresOf = (candidate: string) =>
    versioned.filter(({ input }) => input.measure.candidate.path === measuredPath(candidate) && benchCommit(input.measure) === commit).toSorted((a, b) => a.input.measure.measureId.localeCompare(b.input.measure.measureId));
  for (const candidate of file.substituted) {
    if (measuresOf(candidate).length > 0) throw new ScoreError(`Substituted run ${candidate} has a counted measure in the campaign: a substituted run is never measured`);
  }
  const runs = file.runs.map((candidate): ConfigurationRun => {
    const measures = measuresOf(candidate);
    if (measures.length === 0) throw new ScoreError(`Run ${candidate} has no counted measure in the campaign`);
    for (const { input } of measures) {
      if (!input.measure.counted) throw new ScoreError(`Measure ${input.measure.measureId} of run ${candidate} is not counted`);
    }
    const valid = measures.filter(({ input }) => input.measure.verdict.category !== "invalid");
    if (valid.length > 1) throw new ScoreError(`Run ${candidate} has ${valid.length} measures that are not invalid in the campaign`);
    const chosen = valid[0];
    if (chosen === undefined) throw new ScoreError(`Run ${candidate} has only invalid measures in the campaign`);
    // Une mesure invalide après la mesure retenue serait une remesure sans cause.
    const later = measures.filter(({ input }) => input.measure.measureId > chosen.input.measure.measureId);
    if (later.length > 0) throw new ScoreError(`Run ${candidate} has measures after ${chosen.input.measure.measureId}: ${later.map(({ path }) => path).join(", ")}`);
    const remeasured = measures.filter((entry) => entry !== chosen).map(({ path, input }) => ({ measure: path, reason: input.measure.verdict.reason }));
    const { record, provenance, session, substitution: found } = evidence.get(candidate) as RunEvidence;
    const agent: NonNullable<ConfigurationRun["agent"]> = { stoppedAtCeiling: record.stoppedAtCeiling, ...(record.stoppedBy === undefined ? {} : { stoppedBy: record.stoppedBy }), effortChecked: found.effortChecked, annex: session.annex, ...(session.outputTokens === undefined ? {} : { outputTokens: session.outputTokens }), ...(session.calls === undefined ? {} : { calls: session.calls }), ...(session.witness === undefined ? {} : { witness: session.witness }), ...usageOf(file, tree, `${candidate}/${AGENT_RUN_FILE}`, record, provenance.journal, provenance.stackLogs), ...conditionsOf(record), ...durationsOf(record.startedAt, record.endedAt, session.modelApiMs) };
    return { candidate, measure: chosen.path, input: chosen.input, remeasured, agent };
  });

  const stopped = stoppedRuns(file, tree);
  checkServerVersions([...[...evidence.values()].map(({ record }) => record.modelServer), ...stopped.servers]);
  const { servers: _, ...runsStopped } = stopped;
  const agent: AgentRuns = { ...runsStopped, substituted: [...substituted, ...stopped.substituted] };
  return { file: { id: file.id, tool: file.tool, framing: file.framing, access: file.access.mode, campaign: campaign.path, directory: file.directory, runs: file.runs }, campaignPath: campaign.path, campaign: campaign.campaign, runs, agent };
}

// Les configurations d'une campagne ont le même kit (B1).
export function checkSameKit(files: readonly ConfigurationFile[]): void {
  const first = files[0];
  if (first === undefined) return;
  for (const file of files) {
    if (!sameKit(file.kit, first.kit)) throw new ScoreError(`Configuration ${file.id} declares kit ${JSON.stringify(file.kit)}, where ${first.id} declares ${JSON.stringify(first.kit)}: the configurations of a campaign share one kit`);
  }
  // Un seul kit de cadrage pour toute configuration cadrée (spec 07, Q3).
  const framed = files.filter(({ framing }) => framing === WITH_FRAMING);
  for (const file of framed) {
    if (!sameFramingKit(file.framingKit, framed[0]?.framingKit)) throw new ScoreError(`Configuration ${file.id} declares framing kit ${JSON.stringify(file.framingKit)}, where ${framed[0]?.id} declares ${JSON.stringify(framed[0]?.framingKit)}: the framed configurations of a campaign share one framing kit`);
  }
}

const DIGEST = /^sha256:[0-9a-f]{64}$/;

function checkDeclaration(file: ConfigurationFile): void {
  if (file.format !== CONFIGURATION_FORMAT) throw new ScoreError(`A configuration file is in format ${String(file.format)}, where ${CONFIGURATION_FORMAT} is expected`);
  const text = (value: unknown) => typeof value === "string" && value !== "";
  if (!text(file.model)) throw new ScoreError(`Configuration ${file.id} declares no model`);
  if (!Array.isArray(file.annexModels) || !file.annexModels.every(text)) throw new ScoreError(`Configuration ${file.id} declares no list of annex models`);
  if (file.apiModel !== undefined && !text(file.apiModel)) throw new ScoreError(`Configuration ${file.id} declares an empty API model`);
  if (file.servedModels !== undefined && !(Array.isArray(file.servedModels) && file.servedModels.every(text))) throw new ScoreError(`Configuration ${file.id} declares no list of served models`);
  if (file.customModel !== undefined && file.customModel !== true) throw new ScoreError(`Configuration ${file.id} declares customModel ${JSON.stringify(file.customModel)}, where only true is read`);
  if (!text(file.effort)) throw new ScoreError(`Configuration ${file.id} declares no effort`);
  if (!ACCESS_MODES.includes(file.access?.mode) || !text(file.access.offer)) throw new ScoreError(`Configuration ${file.id} declares no access mode among ${ACCESS_MODES.join(", ")} with its offer`);
  if (![file.kit?.prompt, file.kit?.brief, file.kit?.copyDigest].every((digest) => typeof digest === "string" && DIGEST.test(digest))) throw new ScoreError(`Configuration ${file.id} declares no kit of three sha256 digests`);
  for (const list of [file.runs, file.substituted, file.interruptions]) {
    if (!Array.isArray(list)) throw new ScoreError(`Configuration ${file.id} lacks a list of runs, substituted runs or interruptions`);
  }
  if (file.framing !== WITH_FRAMING) {
    if (file.framingKit !== undefined) throw new ScoreError(`Configuration ${file.id} is without framing and declares a framing kit`);
  } else if (!isFramingKit(file.framingKit)) {
    throw new ScoreError(`Configuration ${file.id} is framed and declares no framing kit of two skills, a notice and a provided stack, each a sha256 digest`);
  }
  const served = file.localModel;
  if (file.access.mode !== "local") {
    if (served !== undefined) throw new ScoreError(`Configuration ${file.id} declares a served model, which only a local access declares`);
  } else if (served === undefined || !DIGEST.test(served.digest) || !positive(served.contextLength) || !positive(served.minAvailableMemoryBytes)) {
    throw new ScoreError(`Configuration ${file.id} declares no local model with the sha256 of its digest, its context length and the available memory it requires`);
  }
}

const positive = (value: unknown) => Number.isInteger(value) && (value as number) > 0;

function isFramingKit(value: unknown): value is FramingKit {
  if (typeof value !== "object" || value === null) return false;
  const kit = value as Record<string, unknown>;
  if (Object.keys(kit).toSorted().join(",") !== "notice,providedStack,skills") return false;
  const skills = kit["skills"];
  if (typeof skills !== "object" || skills === null || Array.isArray(skills)) return false;
  const digests = Object.values(skills);
  return digests.length === 2 && [...digests, kit["notice"], kit["providedStack"]].every((digest) => typeof digest === "string" && DIGEST.test(digest));
}

function durationsOf(start: string, end: string, modelApiMs: number | undefined): BankDurations {
  const durationMs = Date.parse(end) - Date.parse(start);
  return { ...(Number.isFinite(durationMs) && durationMs >= 0 ? { durationMs } : {}), ...(modelApiMs === undefined ? {} : { modelApiMs }) };
}

// La version du serveur de modèle ne change pas dans une configuration (B4).
function checkServerVersions(servers: readonly (ModelServer | undefined)[]): void {
  const versions = [...new Set(servers.flatMap((server) => (server === undefined ? [] : [server.version])))];
  if (versions.length > 1) throw new ScoreError(`The version of the model server changes within the configuration: ${versions.join(", ")}`);
}

// Le modèle servi d'un lancement local est celui de la configuration.
function checkModelServer(file: ConfigurationFile, path: string, record: Evidence): void {
  if (file.access.mode !== "local") return;
  const server = record.modelServer;
  if (server === undefined || typeof server.version !== "string" || server.digest !== file.localModel?.digest || server.contextLength !== file.localModel.contextLength) {
    throw new ScoreError(`${path} was not launched on the model server the configuration declares: ${JSON.stringify(server)}`);
  }
}

// Ce que le lecteur de session reçoit, chaque fichier à l'empreinte que le
// relevé cite.
function contextOf(file: ConfigurationFile, path: string, record: Evidence, texts: { gateway?: string | undefined; rollout?: string | undefined; toolLog?: string | undefined }): SessionContext {
  const read = (ref: FileRef | undefined, text: string | undefined): string | undefined => {
    if (ref === undefined) return undefined;
    if (text === undefined || cited(sha256(text)) !== ref.digest) throw new ScoreError(`${path} cites ${ref.file} with digest ${ref.digest}, which the file does not have`);
    return text;
  };
  const gateway = read(record.gateway, texts.gateway);
  const rollout = read(record.rollout, texts.rollout);
  const toolLog = read(record.toolLog, texts.toolLog);
  return { ...declaredContext(file), ...(gateway === undefined ? {} : { gateway }), ...(rollout === undefined ? {} : { rollout }), ...(toolLog === undefined ? {} : { toolLog }) };
}

// Ce qu'un lecteur de session reçoit de la déclaration.
export function declaredContext({ model, apiModel, servedModels, annexModels, access }: ConfigurationFile): SessionContext {
  return { access: access.mode, model, annexModels, ...(apiModel === undefined ? {} : { apiModel }), ...(servedModels === undefined ? {} : { servedModels }) };
}

// La passerelle fait foi pour le modèle : accès local, ou outil au relais.
const behindGateway = (file: ConfigurationFile) => file.access.mode === "local" || relayed(file.tool, file.access.mode);

function sameKit(a: Kit, b: Kit): boolean {
  return a.prompt === b.prompt && a.brief === b.brief && a.copyDigest === b.copyDigest;
}

// L'usage du cadrage d'un lancement (#315, score/framing-usage.ts), absent sans
// cadrage : un profil sans cadrage ne change pas. Un journal d'accès cité et
// absent se lit « non mesuré » ; à une autre empreinte, il est refusé.
function usageOf(file: ConfigurationFile, tree: ConfigurationTree, path: string, record: Evidence & { startedAt: string }, journal: string | undefined, files: Readonly<Record<string, string>> = {}): { framingUsage?: FramingUsage } {
  if (file.framing !== WITH_FRAMING) return {};
  const stack = record.providedStack;
  const refs = Array.isArray(stack?.accessLog) ? (stack.accessLog as unknown[]) : [];
  const log = (name: string): string | undefined => {
    const ref = refs.find((entry): entry is FileRef => typeof entry === "object" && entry !== null && (entry as FileRef).file === name);
    const text = files[name];
    if (ref === undefined || text === undefined) return undefined;
    if (cited(sha256(text)) !== ref.digest) throw new ScoreError(`${path} cites ${name} with digest ${ref.digest}, which the file does not have`);
    return text;
  };
  const application = log(STACK_LOGS.application);
  const archive = log(STACK_LOGS.archive);
  // Un skill déclaré dont le texte n'est pas lu reste nommé, non mesuré.
  const texts = tree.skillTexts ?? {};
  const names = Object.keys(file.framingKit?.skills ?? {}).toSorted();
  const skills = names.every((name) => texts[name] !== undefined) ? skillsUsage(file.tool, journal, texts) : { loaded: [], partial: [], notLoaded: [], notMeasured: names.map((skill) => ({ skill, reason: "the text of the skills is not read" })) };
  return {
    framingUsage: {
      skills,
      stack: stackUsage({ ...(application === undefined ? {} : { application }), ...(archive === undefined ? {} : { archive }) }, record.startedAt),
      stackLost: stackLoss(stack),
      memory: memoryUsage(record),
    },
  };
}

function conditionsOf(record: { container?: unknown; docker?: unknown }): { conditions?: LaunchConditions } {
  const conditions = launchConditions(record);
  return conditions === undefined ? {} : { conditions };
}

function describe(found: Substitution): string {
  return [...found.models, ...(found.effort === undefined ? [] : [`effort ${found.effort}`])].join(", ");
}

function parse<T>(text: string, what: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ScoreError(`${what} is not JSON`);
  }
}

// Le relevé d'un lancement (agent-run ou interruption) est celui de cette
// configuration, de ce run, et de son kit (B2).
function checkRecord(file: ConfigurationFile, path: string, name: string, record: { configuration: string; run: string; kit: Kit; framingKit?: FramingKit }): void {
  if (record.configuration !== file.id) throw new ScoreError(`${path} is a record of configuration ${record.configuration}, where ${file.id} is expected`);
  if (record.run !== name) throw new ScoreError(`${path} is a record of run ${record.run}, where ${name} is expected`);
  if (!sameKit(record.kit, file.kit)) throw new ScoreError(`${path} was launched with kit ${JSON.stringify(record.kit)}, where the configuration declares ${JSON.stringify(file.kit)}`);
  // Le relevé répète le kit de cadrage, et seulement pour un run cadré (#310).
  if (!sameFramingKit(record.framingKit, file.framingKit)) throw new ScoreError(`${path} was launched with framing kit ${JSON.stringify(record.framingKit)}, where the configuration declares ${JSON.stringify(file.framingKit)}`);
}

interface RunEvidence {
  record: AgentRunRecord;
  provenance: Provenance;
  session: SessionModels;
  substitution: Substitution;
}

function runEvidence(file: ConfigurationFile, candidate: string, provenance: Provenance): RunEvidence {
  const name = candidate.split("/").at(-1) as string;
  if (provenance.agentRun === undefined) throw new ScoreError(`Run ${candidate} has no record of agent-run (${AGENT_RUN_FILE})`);
  const path = `${candidate}/${AGENT_RUN_FILE}`;
  const record = parse<AgentRunRecord>(provenance.agentRun, path);
  if (record.format !== AGENT_RUN_FORMAT) throw new ScoreError(`${path} is in format ${String(record.format)}, where ${AGENT_RUN_FORMAT} is expected`);
  checkRecord(file, path, name, record);
  if (typeof record.stoppedAtCeiling !== "boolean") throw new ScoreError(`${path} does not say whether the run stopped at the ceiling`);
  if (record.stoppedBy !== undefined && !STOP_CAUSES.includes(record.stoppedBy)) throw new ScoreError(`${path} says the run was stopped by ${String(record.stoppedBy)}, where only ${STOP_CAUSES.join(", ")} is known`);
  if (provenance.journal === undefined) throw new ScoreError(`Run ${candidate} has no journal: its model cannot be checked`);
  checkModelServer(file, path, record);
  if (behindGateway(file) && record.gateway === undefined) throw new ScoreError(`${path} cites no log of the bench gateway`);
  const session = sessionModels(file.tool, provenance.journal, contextOf(file, path, record, provenance));
  const found = substitution(file, session);
  // La passerelle ne sert que les modèles et l'effort déclarés (#236, B2).
  if (file.access.mode === "local" && found.substituted) throw new ScoreError(`Run ${candidate}: the bench gateway served ${describe(found)}, which it must refuse: a fault of the bench, never a substitution`);
  return { record, provenance, session, substitution: found };
}

// Relevés d'interruption et de panne du banc, rangés (D2, C7, C8). Chaque
// relevé est contrôlé en entier avant qu'un journal partiel n'en fasse une
// substitution : sinon un relevé « bench » forgé passerait (revue de #233).
function stoppedRuns(file: ConfigurationFile, tree: ConfigurationTree): AgentRuns & { servers: (ModelServer | undefined)[] } {
  const folders = tree.interruptions;
  const prefix = `${INTERRUPTIONS}${file.id}/`;
  const paths = folders.map(({ path }) => path);
  for (const path of file.interruptions) {
    if (!path.startsWith(prefix) || !isPlainPath(path, 4) || !paths.includes(path)) throw new ScoreError(`Record ${path} is not a folder of ${prefix}`);
  }
  const twice = file.interruptions.find((path, index) => file.interruptions.indexOf(path) !== index);
  if (twice !== undefined) throw new ScoreError(`The configuration lists record ${twice} twice`);
  const omitted = paths.filter((path) => !file.interruptions.includes(path));
  if (omitted.length > 0) throw new ScoreError(`The configuration leaves out ${omitted.join(", ")}`);

  const substituted: AgentRuns["substituted"] = [];
  const budget: StoppedRun[] = [];
  const benchFailures: AgentRuns["benchFailures"] = [];
  const servers: (ModelServer | undefined)[] = [];
  for (const { path, files } of folders) {
    const { record, stopped, diagnostic, context } = checkedRecord(file, path, files);
    servers.push(record.modelServer);
    // C7 : un journal partiel qui montre un autre modèle fait une
    // substitution, quelle que soit la cause. Un journal sans ligne de
    // session (coupé avant le premier échange) n'en montre aucun.
    const found = stopped.journal === undefined || file.access.mode === "local" ? undefined : partialSubstitution(file, stopped.journal.text, context);
    if (found?.substituted === true) substituted.push(substitutedRun(path, found));
    else {
      if (stopped.reason !== undefined) benchFailures.push({ ...stopped, reason: stopped.reason, diagnostic: diagnostic as string });
      // Un arrêt du budget a eu lieu pendant l'agent : lui seul a un usage du
      // cadrage.
      if (budgetCause(stopped)) budget.push({ ...stopped, ...usageOf(file, tree, `${path}/${INTERRUPTION_FILE}`, record, stopped.journal?.text, files) });
    }
  }
  const ordered = budget.toSorted((a, b) => a.stoppedAt.localeCompare(b.stoppedAt));
  return { substituted, relaunched: ordered.slice(0, 1), counted: ordered.slice(1), benchFailures, servers };
}

// Cause qui entre dans le budget unique : une interruption, ou une panne du
// banc pendant l'agent (#250).
function budgetCause({ cause, reason }: { cause: string; reason?: string | undefined }): boolean {
  return cause === "interrupted" || BUDGET_BENCH_FAILURES.includes(reason as BenchFailureReason);
}

// Le rangement d'un relevé d'arrêt, partagé avec le plafond de N d'agent-run
// (B5 de la revue de #250, revue de #250) : un journal partiel qui montre une
// substitution sort l'arrêt du budget (C7 de #233), sinon sa cause décide.
export function inRelaunchBudget(file: ConfigurationFile, record: { cause: string; bench?: { reason: string } }, journal: string | undefined, gateway?: string): boolean {
  const context = { ...declaredContext(file), ...(gateway === undefined ? {} : { gateway }) };
  if (journal !== undefined && file.access.mode !== "local" && partialSubstitution(file, journal, context)?.substituted === true) return false;
  return budgetCause({ cause: record.cause, reason: record.bench?.reason });
}

// Heure ISO en UTC : l'ordre des chaînes est celui des heures (D2).
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

function checkedRecord(file: ConfigurationFile, path: string, files: Readonly<Record<string, string>>): { record: InterruptionRecord; stopped: StoppedRun; diagnostic?: string; context: SessionContext } {
  const name = path.split("/").at(-1) as string;
  const recordPath = `${path}/${INTERRUPTION_FILE}`;
  const text = files[INTERRUPTION_FILE];
  if (text === undefined) throw new ScoreError(`Record ${path} has no ${INTERRUPTION_FILE}`);
  const record = parse<InterruptionRecord>(text, recordPath);
  if (record.format !== INTERRUPTION_FORMAT) throw new ScoreError(`${recordPath} is in format ${String(record.format)}, where ${INTERRUPTION_FORMAT} is expected`);
  checkRecord(file, recordPath, name, record);
  for (const time of [record.startedAt, record.stoppedAt]) {
    if (typeof time !== "string" || !UTC_TIME.test(time)) throw new ScoreError(`${recordPath} gives time ${String(time)}, where an ISO time in UTC is expected`);
  }
  let diagnostic: string | undefined;
  if (record.cause === "interrupted") {
    if (typeof record.signal !== "string" || record.signal === "") throw new ScoreError(`${recordPath} is an interruption and gives no signal`);
    if (record.bench !== undefined) throw new ScoreError(`${recordPath} is an interruption and carries a bench failure`);
  } else if (record.cause === "bench") {
    const reason = record.bench?.reason;
    if (!BENCH_FAILURE_REASONS.includes(reason as BenchFailureReason)) throw new ScoreError(`${recordPath}: reason ${String(reason)} is not a bench failure that agent-run detects (${BENCH_FAILURE_REASONS.join(", ")})`);
    const ref = record.bench?.diagnostic;
    if (ref === undefined || files[ref.file] === undefined || files[ref.file] === "") throw new ScoreError(`${recordPath} is a bench failure and has no diagnostic`);
    diagnostic = digested(files, path, ref);
  } else {
    throw new ScoreError(`${recordPath} has cause ${String(record.cause)}, where interrupted or bench is expected`);
  }
  const journal = record.journal === undefined ? undefined : { path: `${path}/${record.journal.file}`, text: digested(files, path, record.journal) };
  const reason = record.cause === "bench" ? (record.bench?.reason as BenchFailureReason) : undefined;
  const server = reason === "model-server-unavailable" || reason === "model-server-lost";
  // Revue de spec de #236 : ces motifs se prouvent par le journal de la
  // passerelle. Un serveur ne tombe qu'en local ; au relais (#256, B6), il
  // peut n'avoir rien servi.
  if (reason === "model-server-lost" && file.access.mode !== "local") throw new ScoreError(`${recordPath}: only a local access has a model server`);
  if (server && !behindGateway(file)) throw new ScoreError(`${recordPath}: only a local access has a model server`);
  if ((server || (reason === "usage-limit-before-start" && relayed(file.tool, file.access.mode))) && record.gateway === undefined) throw new ScoreError(`${recordPath} is a failure of the model server and cites no log of the bench gateway`);
  // B2 de la revue de #250 : une panne « avant l'agent » sort du budget ; son
  // journal ne doit montrer ni session (session jamais ouverte) ni réponse
  // du modèle (limite d'usage avant toute réponse).
  const context = contextOf(file, recordPath, record, { gateway: files[record.gateway?.file ?? GATEWAY_FILE], rollout: files[record.rollout?.file ?? ROLLOUT_FILE], toolLog: files[record.toolLog?.file ?? TOOL_LOG_FILE] });
  if (record.modelServer !== undefined) checkModelServer(file, recordPath, record);
  // C3 de #236 : le serveur tombé n'est une panne du banc qu'avec son journal
  // et la mémoire relevée.
  if (reason === "model-server-lost") {
    if (!sessionStart(file.tool, journal?.text ?? "", context).answered) throw new ScoreError(`${recordPath} is a lost model server and its log of the gateway shows no answer of the model: it was unavailable`);
    const evidence = record.bench?.modelServer;
    const log = evidence?.log === undefined ? undefined : digested(files, path, evidence.log);
    if (log === undefined || log === "" || typeof evidence?.memory?.availableBytes !== "number") throw new ScoreError(`${recordPath} is a lost model server and gives no log of the model server and a reading of the memory`);
  }
  if (reason !== undefined && BEFORE_AGENT_BENCH_FAILURES.includes(reason) && (journal !== undefined || context.gateway !== undefined)) {
    const start = sessionStart(file.tool, journal?.text ?? "", context);
    if (reason === "session-not-started" && start.started) throw new ScoreError(`${recordPath} is labelled session-not-started and its journal shows a session`);
    if ((reason === "usage-limit-before-start" || reason === "model-server-unavailable") && start.answered) throw new ScoreError(`${recordPath} is labelled ${reason} and its journal shows an answer of the model`);
  }
  const apiMs = behindGateway(file) && context.gateway !== undefined ? partialModels(file, context)?.modelApiMs : undefined;
  const stopped: StoppedRun = { ...durationsOf(record.startedAt, record.stoppedAt, apiMs), record: path, stoppedAt: record.stoppedAt, cause: record.cause, ...conditionsOf(record), ...(record.signal === undefined ? {} : { signal: record.signal }), ...(reason === undefined ? {} : { reason }), ...(journal === undefined ? {} : { journal }) };
  return { record, stopped, context, ...(diagnostic === undefined ? {} : { diagnostic }) };
}

function substitutedRun(run: string, found: Substitution): AgentRuns["substituted"][number] {
  return { run, models: found.models, ...(found.effort === undefined ? {} : { effort: found.effort }) };
}

// Le texte d'un fichier du relevé, dont l'empreinte est celle que le relevé
// cite.
function digested(files: Readonly<Record<string, string>>, path: string, ref: { file: string; digest: string }): string {
  const text = files[ref.file];
  if (text === undefined) throw new ScoreError(`Record ${path} cites ${ref.file}, which is not in its folder`);
  const actual = cited(sha256(text));
  if (actual !== ref.digest) throw new ScoreError(`Record ${path} cites ${ref.file} with digest ${ref.digest}, where the file has ${actual}`);
  return text;
}

function partialModels(file: ConfigurationFile, context: SessionContext): SessionModels | undefined {
  try {
    return sessionModels(file.tool, "{}", context);
  } catch (error) {
    if (error instanceof ScoreError) return undefined;
    throw error;
  }
}

function partialSubstitution(file: ConfigurationFile, journal: string, context: SessionContext): Substitution | undefined {
  try {
    return substitution(file, sessionModels(file.tool, journal, context));
  } catch (error) {
    if (error instanceof ScoreError) return undefined;
    throw error;
  }
}

// Historique Git d'un fichier de configuration (score/configuration-git.ts).
export interface ConfigurationHistory {
  file: string;
  // Versions du fichier, de la plus ancienne à la plus récente.
  versions: { commit: string; text: string }[];
  // Le fichier diffère de son dernier commit, ou n'est pas commité.
  modified: boolean;
  // Fichiers supprimés de son répertoire de runs ou de ses relevés.
  deleted: string[];
  // Commit qui ajoute un run ou un relevé.
  addedIn: (path: string) => string;
  isAncestor: (ancestor: string, descendant: string) => boolean;
}

// Champs déclarés, immuables (A2) ; la campagne et les listes s'allongent.
// `framingKit` (#310) : absent des configurations sans cadrage, il ne change
// pas leur empreinte.
const DECLARED_FIELDS = ["format", "id", "tool", "framing", "directory", "model", "apiModel", "servedModels", "customModel", "annexModels", "effort", "access", "localModel", "kit", "framingKit"] as const;

function declared(file: ConfigurationFile): string {
  return JSON.stringify(DECLARED_FIELDS.map((field) => file[field]));
}

// Les déclarations d'une configuration ne changent plus après son premier
// run (A3) ; aucun run ni relevé ne quitte l'historique (A4). Le commit de
// déclaration est le dernier commit qui change un champ déclaré : il doit
// précéder strictement le commit qui ajoute chaque run et chaque relevé.
export function checkConfigurationHistory(file: ConfigurationFile, history: ConfigurationHistory): { declarationCommit: string } {
  const { file: path, versions } = history;
  if (versions.length === 0) throw new ScoreError(`${path} has no commit: the declaration is not frozen`);
  if (history.modified) throw new ScoreError(`${path} differs from its last commit: the declaration is not frozen`);
  const parsed = versions.map(({ commit, text }) => ({ commit, file: parse<ConfigurationFile>(text, `${path} at ${commit}`) }));
  const last = parsed.at(-1) as (typeof parsed)[number];
  if (JSON.stringify(last.file) !== JSON.stringify(file)) throw new ScoreError(`The configuration given is not the file at its last commit ${last.commit}`);
  const first = parsed[0] as (typeof parsed)[number];
  if ([first.file.runs, first.file.substituted, first.file.interruptions].some((list) => Array.isArray(list) && list.length > 0)) {
    throw new ScoreError(`The first version of ${path} lists runs: a configuration is committed with no run, before its first run`);
  }
  let declarationCommit = first.commit;
  parsed.forEach((version, index) => {
    const previous = parsed[index - 1];
    if (previous !== undefined && declared(version.file) !== declared(previous.file)) declarationCommit = version.commit;
  });
  for (const added of [...file.runs, ...file.substituted, ...file.interruptions]) {
    const commit = history.addedIn(added);
    if (commit === declarationCommit || !history.isAncestor(declarationCommit, commit)) {
      throw new ScoreError(`The declaration of ${path} changes in ${declarationCommit}, after ${added} (added in ${commit}): the declarations do not change after the first run`);
    }
  }
  if (history.deleted.length > 0) throw new ScoreError(`The history of ${path} deletes ${history.deleted.join(", ")}: a run or a record never leaves the history`);
  return { declarationCommit };
}
