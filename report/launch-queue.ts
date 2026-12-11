// File d'attente des lancements d'une campagne (#239). Le fichier de campagne
// porte une note, que le score ne lit pas : l'attente entre la création d'une
// exécution de CI et le démarrage réel du job qui mesure, relevée dans le
// journal du lanceur versionné à côté de lui (scripts/launch-phase-d.ts). Le
// rapport recalcule chaque chiffre depuis ce journal et refuse une note qui en
// diffère. Une observation : aucune conclusion sur les mesures.
import { ScoreError } from "../score/input.ts";
import { cited, sha256 } from "../shared/digest.ts";

export interface LaunchQueueNote {
  journal: { file: string; digest: string };
  observation: string;
  // Attentes, en secondes, par suite de rangs ; ensemble, tous les rangs.
  waits: { ranks: [number, number]; minSeconds: number; maxSeconds: number }[];
  // Jobs simultanés au plus sur le plan du compte, et sa source.
  concurrentJobs: { limit: number; plan: string; source: string };
  groupsPerRun: number;
}

export interface LaunchQueue {
  journal: string;
  concurrentJobs: LaunchQueueNote["concurrentJobs"];
  groupsPerRun: number;
  launches: { rank: number; launch: string; runId: string; createdAt: string; startedAt: string; waitMs: number }[];
  groups: { ranks: [number, number]; minMs: number; maxMs: number }[];
  // Plus petits écarts entre deux lancements et entre deux démarrages.
  minLaunchGapMs: number;
  minStartGapMs: number;
}

interface Journal {
  benchCommit: string;
  launches: { rank: number; launch: string; dispatchedAt: string; databaseId: number; createdAt: string; attempts: { startedAt: string | null }[] }[];
}

export function launchQueue(note: LaunchQueueNote, text: string, benchCommit: string): LaunchQueue {
  const { file, digest } = note.journal;
  const refuse = (why: string): never => {
    throw new ScoreError(`The launch queue note of the campaign, on ${file}: ${why}`);
  };
  if (cited(sha256(text)) !== digest) refuse(`digest ${digest}, where the file has ${cited(sha256(text))}`);
  const journal = JSON.parse(text) as Journal;
  if (journal.benchCommit !== benchCommit) refuse(`the journal is of bench commit ${journal.benchCommit}, the campaign of ${benchCommit}`);
  const launches = journal.launches.map(({ rank, launch, databaseId, createdAt, attempts }, index) => {
    // La dernière tentative est celle qui a mesuré.
    const startedAt = attempts.at(-1)?.startedAt;
    if (rank !== index + 1 || typeof startedAt !== "string") return refuse(`launch ${index + 1} has no start, or is not at its rank`);
    return { rank, launch, runId: String(databaseId), createdAt, startedAt, waitMs: Date.parse(startedAt) - Date.parse(createdAt) };
  });
  const gaps = (dates: string[]) => dates.slice(1).map((date, index) => Date.parse(date) - Date.parse(dates[index] as string));
  const startGaps = gaps(launches.map(({ startedAt }) => startedAt));
  if (startGaps.some((gap) => !(gap > 0))) refuse("the starts do not follow the order of the launches");

  if (note.waits.flatMap(({ ranks: [from, to] }) => Array.from({ length: to - from + 1 }, (_, index) => from + index)).join() !== launches.map(({ rank }) => rank).join()) refuse(`its ranks are not the ${launches.length} of the journal`);
  const groups = note.waits.map(({ ranks, minSeconds, maxSeconds }) => {
    const waits = launches.slice(ranks[0] - 1, ranks[1]).map(({ waitMs }) => waitMs);
    const [minMs, maxMs] = [Math.min(...waits), Math.max(...waits)];
    if (minMs !== minSeconds * 1000 || maxMs !== maxSeconds * 1000) refuse(`launches ${ranks.join(" to ")} are said to wait ${minSeconds} to ${maxSeconds} s, where the journal gives ${minMs / 1000} to ${maxMs / 1000} s`);
    return { ranks, minMs, maxMs };
  });
  return {
    journal: file,
    concurrentJobs: note.concurrentJobs,
    groupsPerRun: note.groupsPerRun,
    launches,
    groups,
    minLaunchGapMs: Math.min(...gaps(journal.launches.map(({ dispatchedAt }) => dispatchedAt))),
    minStartGapMs: Math.min(...startGaps),
  };
}
