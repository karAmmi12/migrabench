// La note d'un fichier de campagne sur la file d'attente des lancements
// (#239) : ses chiffres se relisent dans le journal du lanceur, versionné à
// côté de lui, et le rapport refuse une note qui dit autre chose. Entrées : le
// vrai journal de la phase D (exécutions 48835057672 à 48838287618) et la
// vraie campagne.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type LaunchQueueNote, launchQueue } from "../../report/launch-queue.ts";
import { reportModel } from "../../report/model.ts";
import { limits } from "../../report/public.ts";
import { renderTechnical } from "../../report/technical.ts";
import { cited, sha256 } from "../../shared/digest.ts";
import { ROOT } from "../../shared/root.ts";
import { demonstrationInputs } from "./demonstration.ts";

const CAMPAIGN = "results/campaigns/20261211-fcd6236-as-is.json";
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const { benchCommit, notes } = JSON.parse(read(CAMPAIGN)) as { benchCommit: string; notes: { launchQueue: LaunchQueueNote } };
const note = notes.launchQueue;
const journal = read(note.journal.file);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
// Un journal modifié, cité à sa nouvelle empreinte.
const changed = (change: (launches: { startedAt: string }[]) => void) => {
  const copy = JSON.parse(journal) as { launches: { attempts: { startedAt: string }[] }[] };
  change(copy.launches.map(({ attempts }) => attempts.at(-1) as { startedAt: string }));
  const altered = JSON.stringify(copy);
  return [{ ...note, journal: { ...note.journal, digest: cited(sha256(altered)) } }, altered] as const;
};

describe("the launch queue of the AS-IS campaign", () => {
  const queue = launchQueue(note, journal, benchCommit);

  it("is read in the launcher's journal: creation to start, launch by launch", () => {
    expect(queue.launches.map(({ waitMs }) => waitMs / 1000)).toEqual([13, 24, 12, 13, 13, 21, 14, 379, 528, 519, 589, 639, 620, 909, 922]);
    expect(queue.groups.map(({ ranks, minMs, maxMs }) => [ranks, minMs / 1000, maxMs / 1000])).toEqual([[[1, 7], 12, 24], [[8, 15], 379, 922]]);
  });

  it("says in its sentence the figures of its waits", () => {
    for (const { ranks, minSeconds, maxSeconds } of note.waits) {
      expect(note.observation).toContain(`${minSeconds} à ${maxSeconds} s`);
      expect(note.observation).toContain(`rangs ${ranks[0]} à ${ranks[1]}`);
    }
  });

  it("gives the smallest gap between two launches, and between two starts", () => {
    expect(queue.minLaunchGapMs).toBe(73_563);
    expect(queue.minStartGapMs).toBe(54_000);
  });

  it("refuses a note whose figures, ranks, digest or commit are not those of the journal", () => {
    const [first, second] = note.waits as [LaunchQueueNote["waits"][number], LaunchQueueNote["waits"][number]];
    expect(() => launchQueue({ ...note, waits: [{ ...first, minSeconds: 11 }, second] }, journal, benchCommit)).toThrow("11 to 24 s");
    expect(() => launchQueue({ ...note, waits: [first] }, journal, benchCommit)).toThrow("ranks");
    expect(() => launchQueue(note, `${journal} `, benchCommit)).toThrow("digest");
    expect(() => launchQueue(note, journal, "0".repeat(40))).toThrow("bench commit");
  });

  it("refuses a journal whose starts do not follow the order of the launches", () => {
    const [altered, text] = changed((starts) => ([starts[8]!.startedAt, starts[9]!.startedAt] = [starts[9]!.startedAt, starts[8]!.startedAt]));
    expect(() => launchQueue(altered, text, benchCommit)).toThrow("order");
  });

  it("is an observation in the limits of both pages, without any conclusion, and absent without a note", () => {
    const model = reportModel(demonstrationInputs());
    const queued = { ...model, launchQueue: queue };
    const shown = text(limits(queued));
    expect(shown).toContain("de 12 s à 24 s pour les lancements 1 à 7, de 6 min 19 s à 15 min 22 s pour les lancements 8 à 15");
    expect(shown).toContain("C'est une observation : aucune conclusion n'en est tirée sur les mesures.");
    expect(text(renderTechnical(queued))).toContain("54 s entre deux démarrages");
    expect(limits(model)).toBe("");
    expect(renderTechnical(model)).not.toContain("démarrages");
  });
});
