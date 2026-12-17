// Gel des critères d'une campagne `campaign/2` (spec de l'étape 6, « Les
// quatre phases » ; revue de conception de #233, points G2 à G4, validée par
// Karim le 04/12).
//
// - G2 : le commit de gel suit les déclarations (score/hypothesis.json et
//   chaque configuration), précède strictement le commit qui ajoute chaque
//   run et chaque relevé, et précède le commit du banc de la campagne. Après
//   lui, un commit qui change gates/, oracle/ ou score/ doit être une
//   correction admise, listée par le fichier de campagne, sauf les deux bases
//   d'avis refigées en phase D. Le score ne peut pas vérifier qu'une
//   correction ne s'appuie sur aucun candidat : la PR le dit (limite).
// - G3 : le legacy et le kit ne changent plus après le gel, aucune correction
//   admise ne les touche.
// - G4 : une mesure comptée d'une référence ou d'un run de la campagne, à un
//   autre commit du banc qui suit le gel, est une mesure d'une phase D
//   abandonnée : elle est listée, sinon recommencer la phase D en silence
//   permettrait de choisir ses mesures.
//
// Second gel (spec 07, « Le second gel » ; ADR 0016 ; revue de conception de
// #310, point 6, validée par Karim le 16/12). Une campagne qui a un G2
// (`secondFreeze`) :
// - G1 précède strictement G2, qui précède strictement le commit du banc ;
// - les configurations cadrées sont déclarées avant G2, leurs runs et relevés
//   ajoutés strictement après ; les autres restent sous G1 ;
// - entre G1 et G2, gates/ et oracle/ ne changent que par une correction
//   admise ou une base d'avis ; score/ par une correction admise, ou par un
//   changement listé dans `betweenFreezes`, fichiers exacts, tous de la liste
//   blanche ; prompts/framing/ est libre ;
// - après G2, prompts/framing/ ne change jamais, même par une correction
//   admise ; le reste suit la règle de G1 ;
// - les mesures abandonnées sont d'une phase D d'après G2.
//
// Fonction pure sur un historique donné ; score/freeze-git.ts le lit dans
// Git.
import { cited, sha256 } from "../shared/digest.ts";
import type { CampaignFile, ListedMeasure, VersionedMeasure } from "./campaign-file.ts";
import { measuredPath } from "./configuration.ts";
import { ScoreError } from "./input.ts";
import { benchCommit, REFERENCE_CANDIDATE } from "./profile.ts";

export const FROZEN_PATHS = ["gates/", "oracle/", "score/", "fixtures/legacy-app/", "prompts/as-is/"] as const;
// Chemins gelés qu'aucune correction admise ne change (G3).
export const NEVER_ADMITTED = ["fixtures/legacy-app/", "prompts/as-is/"] as const;
// Bases d'avis npm et Maven, refigées en phase D (spec, phase D, étape 1).
export const REFROZEN_DATABASES = ["gates/tools/osv/db.json", "score/maven/db.json"] as const;
// Le kit de cadrage, gelé par G2 (spec 07).
export const FRAMING_PATH = "prompts/framing/";
// Le kit entier, tel que framingKit le recalcule : prompts/framing/ et le
// code de la pile fournie (revue de la spec de #310).
export const FRAMING_KIT_PATHS = [FRAMING_PATH, "runner/provided-stack/", "fixtures/archive-service/server.ts"] as const;
// Fichiers de score/ qui peuvent changer entre G1 et G2 (spec 07, « Les trois
// protections du verdict », point 1). Copie de SCORE_ALLOWLIST
// (scripts/score-allowlist.ts), que score/ ne peut pas importer : un test
// exige qu'elles soient égales.
export const BETWEEN_FREEZES_ALLOWLIST = [
  "score/freeze.ts",
  "score/freeze-git.ts",
  "score/configuration.ts",
  "score/configuration-git.ts",
  "score/campaign-file.ts",
  "score/campaign-checks.ts",
  "score/kit-campaign.ts",
  "score/calibration-runs.ts",
  "score/calibration-runs-git.ts",
  "score/conditions.ts",
  "score/framing-usage.ts",
  "score/cost.ts",
  "score/tool-profile.ts",
] as const;

export interface FreezeHistory {
  isAncestor: (ancestor: string, descendant: string) => boolean;
  // Commits de `from..to` qui changent un fichier sous `paths`, avec ces
  // fichiers.
  changes: (from: string, to: string, paths: readonly string[]) => { commit: string; files: string[] }[];
}

export interface FreezeInputs {
  campaign: CampaignFile;
  // Dernier commit de score/hypothesis.json.
  hypothesisCommit: string;
  configurations: {
    id: string;
    // Configuration cadrée : déclarée avant G2, ses runs après lui.
    framed?: boolean;
    // Dernier commit qui change un champ déclaré (score/configuration.ts).
    declarationCommit: string;
    // Commits qui ajoutent ses runs et ses relevés.
    added: string[];
    // Ses runs, comptés ou substitués.
    candidates: string[];
  }[];
  versioned: readonly VersionedMeasure[];
  // Listes qui exemptent des mesures du contrôle G4 (revue de conception de
  // #310, points 3 à 5) : prompts/framing/exempted-measures.json pour la
  // nouvelle campagne, la liste `measures` de la nouvelle campagne pour la
  // relecture de l'AS-IS.
  exemptions?: readonly Exemption[];
  // Le sha256 de chaque fichier du dossier d'une mesure versionnée.
  measureFiles?: (path: string) => Readonly<Record<string, string>> | undefined;
  // Les commits des corrections admises de la campagne précédente : exigés
  // avec un second gel (revue Gemini de #333).
  previousAdmitted?: readonly string[];
}

// Une liste d'exemption : ses mesures, du commit du banc et des candidats
// qu'elle exempte (les candidats ne sont pas contrôlés s'ils manquent).
export interface Exemption {
  source: string;
  benchCommit: string;
  candidates?: readonly string[];
  // Sans `files` : une mesure abandonnée d'une campagne suivante, que son
  // fichier liste par son seul chemin (relecture Gemini de #333).
  measures: readonly (ListedMeasure | { path: string; files?: undefined })[];
}

const under = (file: string, paths: readonly string[]) => paths.some((path) => file.startsWith(path));

export function checkCriteriaFreeze({ campaign, hypothesisCommit, configurations, versioned, exemptions = [], measureFiles, previousAdmitted }: FreezeInputs, history: FreezeHistory): void {
  const freeze = campaign.criteriaFreeze;
  if (freeze === undefined) throw new ScoreError("The campaign gives no commit of the criteria freeze");
  const bench = campaign.benchCommit;
  const second = campaign.secondFreeze;
  if (!history.isAncestor(freeze, bench)) throw new ScoreError(`The criteria freeze ${freeze} is not an ancestor of the bench commit ${bench}`);
  if (second !== undefined) {
    if (second === freeze || !history.isAncestor(freeze, second)) throw new ScoreError(`The second freeze ${second} does not follow the criteria freeze ${freeze}`);
    if (second === bench || !history.isAncestor(second, bench)) throw new ScoreError(`The second freeze ${second} does not precede the bench commit ${bench}`);
  }
  if (!history.isAncestor(hypothesisCommit, freeze)) throw new ScoreError(`The last commit of score/hypothesis.json, ${hypothesisCommit}, does not precede the criteria freeze ${freeze}`);
  for (const { id, framed, declarationCommit, added } of configurations) {
    const [own, name] = framed === true && second !== undefined ? [second, "second freeze"] : [freeze, "criteria freeze"];
    if (!history.isAncestor(declarationCommit, own)) throw new ScoreError(`The declaration of configuration ${id}, in ${declarationCommit}, does not precede the ${name} ${own}`);
    for (const commit of added) {
      if (commit === own || !history.isAncestor(own, commit)) throw new ScoreError(`The ${name === "second freeze" ? "second" : "criteria"} freeze ${own} does not precede ${commit}, which adds a run or a record of configuration ${id}`);
    }
  }

  const admitted = new Set((campaign.admittedFixes ?? []).map(({ commit }) => commit));
  const changing = new Set<string>();
  if (second === undefined) {
    // G2, G3 : ce qui change après le gel.
    for (const { commit, frozen } of frozenChanges(history, freeze, bench, FROZEN_PATHS)) {
      changing.add(commit);
      const never = frozen.filter((file) => under(file, NEVER_ADMITTED));
      if (never.length > 0) throw new ScoreError(`Commit ${commit} changes ${never.join(", ")}, which no fix may change after the criteria freeze`);
      if (!admitted.has(commit)) throw new ScoreError(`Commit ${commit} changes ${frozen.join(", ")} after the criteria freeze ${freeze}, and is not an admitted fix of the campaign`);
    }
  } else {
    // Avant G2, seules les corrections admises de la campagne précédente
    // (#270, #272) ; un autre changement passe par betweenFreezes (revue
    // Gemini de #333).
    if (previousAdmitted === undefined) throw new ScoreError("The admitted fixes of the previous campaign are not given: the fixes between the freezes cannot be checked");
    for (const commit of admitted) {
      if (history.isAncestor(commit, second) && !previousAdmitted.includes(commit)) throw new ScoreError(`Commit ${commit} is an admitted fix before the second freeze ${second}, where only the admitted fixes of the previous campaign are: a change between the freezes is listed in betweenFreezes`);
    }
    checkBetweenFreezes(campaign, history, admitted, changing);
    for (const { commit, frozen } of frozenChanges(history, second, bench, [...FROZEN_PATHS, ...FRAMING_KIT_PATHS])) {
      changing.add(commit);
      const never = frozen.filter((file) => under(file, [...NEVER_ADMITTED, ...FRAMING_KIT_PATHS]));
      if (never.length > 0) throw new ScoreError(`Commit ${commit} changes ${never.join(", ")}, which no fix may change after the second freeze`);
      if (!admitted.has(commit)) throw new ScoreError(`Commit ${commit} changes ${frozen.join(", ")} after the second freeze ${second}, and is not an admitted fix of the campaign`);
    }
  }
  for (const commit of admitted) {
    if (!changing.has(commit)) throw new ScoreError(`Admitted fix ${commit} changes nothing frozen between the criteria freeze ${freeze} and the bench commit ${bench}`);
  }

  // G4 : les mesures d'une phase D abandonnée, d'après G2 s'il existe.
  const start = second ?? freeze;
  const groups = campaign.abandoned ?? [];
  for (const group of groups) {
    if (group.benchCommit === bench || !history.isAncestor(group.benchCommit, bench) || group.benchCommit === second || !history.isAncestor(start, group.benchCommit)) {
      throw new ScoreError(`Abandoned measures of bench commit ${group.benchCommit} are not between the ${second === undefined ? "criteria" : "second"} freeze ${start} and the bench commit ${bench}`);
    }
    if (!history.isAncestor(group.benchCommit, group.fix) || !history.isAncestor(group.fix, bench)) throw new ScoreError(`The fix ${group.fix} of abandoned measures is not between their bench commit ${group.benchCommit} and ${bench}`);
  }
  const listed = new Set([...groups.flatMap(({ measures }) => measures), ...exemptions.flatMap((exemption) => exemptedPaths(exemption, versioned, measureFiles))]);
  const candidates = new Set([REFERENCE_CANDIDATE, ...configurations.flatMap(({ candidates: runs }) => runs.map(measuredPath))]);
  for (const { path, input } of versioned) {
    const { measure } = input;
    if (!measure.counted || !candidates.has(measure.candidate.path)) continue;
    const commit = benchCommit(measure);
    if (commit === bench || listed.has(path) || !history.isAncestor(freeze, commit)) continue;
    throw new ScoreError(`Measure ${path} is at bench commit ${commit}, after the criteria freeze, and is not listed as abandoned`);
  }
}

// Les commits de `from..to` qui changent un fichier gelé, hors bases d'avis.
function frozenChanges(history: FreezeHistory, from: string, to: string, paths: readonly string[]): { commit: string; frozen: string[] }[] {
  return history
    .changes(from, to, paths)
    .map(({ commit, files }) => ({ commit, frozen: files.filter((file) => under(file, paths) && !(REFROZEN_DATABASES as readonly string[]).includes(file)) }))
    .filter(({ frozen }) => frozen.length > 0);
}

// Entre G1 et G2 (point 6 de la revue de conception de #310).
function checkBetweenFreezes(campaign: CampaignFile, history: FreezeHistory, admitted: ReadonlySet<string>, changing: Set<string>): void {
  const [freeze, second] = [campaign.criteriaFreeze as string, campaign.secondFreeze as string];
  const declared = new Map((campaign.betweenFreezes ?? []).map((change) => [change.commit, change]));
  const seen = new Set<string>();
  for (const { commit, frozen } of frozenChanges(history, freeze, second, FROZEN_PATHS)) {
    changing.add(commit);
    const never = frozen.filter((file) => under(file, NEVER_ADMITTED));
    if (never.length > 0) throw new ScoreError(`Commit ${commit} changes ${never.join(", ")}, which no fix may change after the criteria freeze`);
    if (admitted.has(commit)) continue;
    const outside = frozen.filter((file) => !file.startsWith("score/"));
    if (outside.length > 0) throw new ScoreError(`Commit ${commit} changes ${outside.join(", ")} between the two freezes, and is not an admitted fix of the campaign`);
    const change = declared.get(commit);
    if (change === undefined) throw new ScoreError(`Commit ${commit} changes ${frozen.join(", ")} between the two freezes, and is not listed in betweenFreezes`);
    seen.add(commit);
    const forbidden = frozen.filter((file) => !(BETWEEN_FREEZES_ALLOWLIST as readonly string[]).includes(file));
    if (forbidden.length > 0) throw new ScoreError(`Commit ${commit} changes ${forbidden.join(", ")}, which no change between the two freezes may change (spec 07, allowlist of score/)`);
    if (JSON.stringify(frozen.toSorted()) !== JSON.stringify(change.files.toSorted())) throw new ScoreError(`Commit ${commit} changes ${frozen.join(", ")}, where betweenFreezes lists ${change.files.join(", ")}`);
  }
  for (const commit of declared.keys()) {
    if (!seen.has(commit)) throw new ScoreError(`betweenFreezes lists ${commit}, which changes nothing of score/ between the two freezes`);
  }
}

// Les mesures qu'exempte une liste, chacune contrôlée : versionnée, aux mêmes
// fichiers et empreintes, comptée, du commit du banc et d'un candidat de la
// liste. Une entrée fausse refuse, jamais ne s'ignore.
function exemptedPaths({ source, benchCommit: commit, candidates, measures }: Exemption, versioned: readonly VersionedMeasure[], measureFiles: FreezeInputs["measureFiles"]): string[] {
  const byPath = new Map(versioned.map((entry) => [entry.path, entry.input.measure]));
  const seen = new Set<string>();
  for (const { path, files } of measures) {
    if (seen.has(path)) throw new ScoreError(`${source} lists ${path} twice`);
    seen.add(path);
    const measure = byPath.get(path);
    const actual = measureFiles?.(path);
    if (measure === undefined || actual === undefined) throw new ScoreError(`${source} lists ${path}, which is not a versioned measure`);
    const sorted = (record: Readonly<Record<string, string>>) => JSON.stringify(Object.entries(record).toSorted(([a], [b]) => a.localeCompare(b)));
    if (files !== undefined && sorted(files) !== sorted(actual)) throw new ScoreError(`${source} lists ${path} with other files or digests than it has`);
    if (!measure.counted) throw new ScoreError(`${source} lists ${path}, which is not a counted measure`);
    if (benchCommit(measure) !== commit) throw new ScoreError(`${source} lists ${path}, a measure of bench commit ${benchCommit(measure)}, where it exempts measures of ${commit}`);
    if (candidates !== undefined && !candidates.includes(measure.candidate.path)) throw new ScoreError(`${source} lists ${path}, a measure of ${measure.candidate.path}, which is not a candidate it exempts`);
  }
  return [...seen];
}

// Les mesures de décembre que la nouvelle campagne ne prend pas pour des
// mesures abandonnées (spec 07, « Configurations et campagne » ; revue de
// conception de #310, point 3, validée par Karim le 16/12) : produites par
// scripts/exempted-measures.ts, gelées par G2.
export const EXEMPTED_MEASURES_PATH = `${FRAMING_PATH}exempted-measures.json`;
export const EXEMPTED_MEASURES_FORMAT = "exempted-measures/1";

export interface ExemptedMeasuresFile {
  format: typeof EXEMPTED_MEASURES_FORMAT;
  // Le fichier de la campagne AS-IS et son sha256.
  campaign: { file: string; digest: string };
  // Les mesures des runs de ses configurations, et ses références.
  measures: ListedMeasure[];
  references: ListedMeasure[];
}

const DIGEST = /^sha256:[0-9a-f]{64}$/;

function checkListed(entries: unknown, source: string): ListedMeasure[] {
  const valid = (entry: unknown): entry is ListedMeasure => {
    const { path, files } = (entry ?? {}) as { path?: unknown; files?: unknown };
    if (typeof path !== "string" || path === "" || typeof files !== "object" || files === null || Array.isArray(files)) return false;
    const values = Object.values(files);
    return values.length > 0 && values.every((value) => typeof value === "string" && DIGEST.test(value));
  };
  if (!Array.isArray(entries) || !entries.every(valid)) throw new ScoreError(`${source} lists an entry without its path and the sha256 of its files`);
  return entries;
}

// La liste, contrôlée contre le fichier de la campagne AS-IS (`previous`) et
// les runs de ses configurations (chemins mesurés).
export function exemptedMeasures(value: unknown, previous: { path: string; text: string; runs: readonly string[] }): Exemption[] {
  const source = EXEMPTED_MEASURES_PATH;
  const file = (value ?? {}) as Partial<ExemptedMeasuresFile>;
  if (file.format !== EXEMPTED_MEASURES_FORMAT) throw new ScoreError(`${source} is in format ${String(file.format)}, where ${EXEMPTED_MEASURES_FORMAT} is expected`);
  if (file.campaign?.file !== previous.path) throw new ScoreError(`${source} cites ${String(file.campaign?.file)}, where the measures it exempts are of ${previous.path}`);
  const actual = cited(sha256(previous.text));
  if (file.campaign.digest !== actual) throw new ScoreError(`${source} cites ${previous.path} with digest ${String(file.campaign.digest)}, where the file has ${actual}`);
  const measures = checkListed(file.measures, source);
  const references = checkListed(file.references, source);
  const campaign = JSON.parse(previous.text) as CampaignFile;
  const paths = (list: readonly { path: string }[] | readonly string[]) => list.map((entry) => (typeof entry === "string" ? entry : entry.path)).toSorted();
  if (JSON.stringify(paths(references)) !== JSON.stringify(paths(campaign.references))) {
    throw new ScoreError(`${source} lists the references ${paths(references).join(", ")}, where ${previous.path} cites ${paths(campaign.references).join(", ")}`);
  }
  return [
    { source, benchCommit: campaign.benchCommit, candidates: [...previous.runs], measures },
    { source, benchCommit: campaign.benchCommit, candidates: [REFERENCE_CANDIDATE], measures: references },
  ];
}

// Les listes des campagnes qui suivent celle-ci (`previousCampaign`), vues de
// sa relecture : elle n'exempte que leurs mesures listées.
// `runs` : les runs des configurations de cette campagne ; ses mesures sont
// celles de leurs candidats ou du candidat de référence (point 4).
export function laterExemptions(campaign: { path: string; text: string }, campaigns: readonly { path: string; file: CampaignFile; runs: readonly string[] }[]): Exemption[] {
  const actual = cited(sha256(campaign.text));
  return campaigns.flatMap(({ path, file, runs }) => {
    const previous = file.previousCampaign;
    if (previous?.file !== campaign.path) return [];
    if (previous.digest !== actual) throw new ScoreError(`${path} follows ${campaign.path} at digest ${previous.digest}, where the file has ${actual}`);
    if (file.measures === undefined) throw new ScoreError(`${path} follows another campaign and does not list its measures`);
    const candidates = [...runs.map(measuredPath), REFERENCE_CANDIDATE];
    // Ses mesures abandonnées aussi, de ses mêmes candidats (relecture Gemini
    // de #333) : ses propres contrôles les situent dans son historique.
    const abandoned = (file.abandoned ?? []).map((group): Exemption => ({ source: path, benchCommit: group.benchCommit, candidates, measures: group.measures.map((measure) => ({ path: measure })) }));
    return [{ source: path, benchCommit: file.benchCommit, candidates, measures: checkListed(file.measures, path) }, ...abandoned];
  });
}
