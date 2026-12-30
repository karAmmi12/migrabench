// L'ordre complet d'une campagne et les démarrages dans le désordre (#317,
// revue de conception, points A2 et A5). Un ordre incomplet, que la forme du
// kit laisse passer (score/kit-campaign.ts), ne se lance pas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkKitCampaign, KIT_CAMPAIGN_PATH, type PhaseDEntry } from "../score/kit-campaign.ts";
import { type JournalEntry, kitOrderProblem, startsOutOfOrder } from "../scripts/phase-d-launches.ts";
import { ROOT } from "../shared/root.ts";
import { FOUR_CONFIGURATIONS, TEST_ORDER, testKit } from "./support/test-order.ts";

const kitOf = (phaseD: PhaseDEntry[], n = 5) => checkKitCampaign(testKit(phaseD, n), "test kit");
const candidates = (...ids: string[]) => ids.flatMap((configuration) => [1, 2, 3, 4, 5].map((rank) => ({ configuration, rank })));
const [A, B, C, D] = FOUR_CONFIGURATIONS.map(({ id }) => id) as [string, string, string, string];
const asIs = checkKitCampaign(JSON.parse(readFileSync(`${ROOT}/${KIT_CAMPAIGN_PATH}`, "utf8")), KIT_CAMPAIGN_PATH);

describe("kitOrderProblem", () => {
  it("accepts the 25 launches of the table of spec 07", () => {
    expect(TEST_ORDER).toHaveLength(25);
    expect(kitOrderProblem(kitOf(TEST_ORDER), FOUR_CONFIGURATIONS)).toBeNull();
  });

  it("accepts the AS-IS kit, with and without the framed configurations in the repository", () => {
    expect(kitOrderProblem(asIs, FOUR_CONFIGURATIONS)).toBeNull();
    expect(kitOrderProblem(asIs, FOUR_CONFIGURATIONS.slice(0, 2))).toBeNull();
  });

  it("refuses an order without one of the versioned configurations", () => {
    const three = kitOf([{ reference: 1 }, { reference: 2 }, { reference: 3 }, { reference: 4 }, ...candidates(A, B, C), { reference: 5 }]);
    expect(kitOrderProblem(three, FOUR_CONFIGURATIONS)).toBe(`the order has no launch of ${D}`);
    const two = kitOf([{ reference: 1 }, { reference: 2 }, { reference: 3 }, { reference: 4 }, ...candidates(A, B), { reference: 5 }]);
    expect(kitOrderProblem(two, FOUR_CONFIGURATIONS)).toBe(`the order has no launch of ${C}, ${D}`);
  });

  it("refuses a configuration that is not versioned", () => {
    expect(kitOrderProblem(kitOf(TEST_ORDER), FOUR_CONFIGURATIONS.slice(0, 3))).toBe(`the order launches ${D}, which is not a configuration of this campaign`);
  });

  it("refuses a framing kit of two configurations, even if no other is versioned", () => {
    const two = kitOf([{ reference: 1 }, { reference: 2 }, { reference: 3 }, { reference: 4 }, ...candidates(A, B), { reference: 5 }]);
    expect(kitOrderProblem(two, FOUR_CONFIGURATIONS.slice(0, 2))).toBe("the order has 15 launches of 2 configurations, where the framing campaign has 25 of 4");
  });

  it("refuses references that do not follow each group of five candidates", () => {
    const grouped = kitOf([{ reference: 1 }, { reference: 2 }, { reference: 3 }, { reference: 4 }, ...candidates(A, B, C, D), { reference: 5 }]);
    expect(kitOrderProblem(grouped, FOUR_CONFIGURATIONS)).toBe("the references are at ranks 1, 2, 3, 4, 25, where the framing campaign has them at 1, 7, 13, 19, 25");
  });
});

describe("startsOutOfOrder", () => {
  const entry = (rank: number, ...starts: string[]): JournalEntry => ({
    rank,
    launch: `launch ${rank}`,
    candidate: "",
    dispatchedAt: "2026-12-11T10:00:00.000Z",
    databaseId: rank,
    headSha: "a".repeat(40),
    createdAt: "2026-12-11T10:00:00Z",
    attempts: starts.map((startedAt, index) => ({ attempt: index + 1, jobCreatedAt: startedAt, startedAt })),
  });

  it("finds nothing when each launch started after the previous one", () => {
    expect(startsOutOfOrder([entry(1, "2026-12-11T10:01:00Z"), entry(2, "2026-12-11T10:02:00Z")])).toEqual([]);
  });

  it("finds a launch that overtook the previous one in the queue, or started with it", () => {
    expect(startsOutOfOrder([entry(1, "2026-12-11T10:03:00Z"), entry(2, "2026-12-11T10:02:00Z"), entry(3, "2026-12-11T10:02:00Z")])).toEqual([
      { rank: 2, startedAt: "2026-12-11T10:02:00Z", previousRank: 1, previousStartedAt: "2026-12-11T10:03:00Z" },
      { rank: 3, startedAt: "2026-12-11T10:02:00Z", previousRank: 2, previousStartedAt: "2026-12-11T10:02:00Z" },
    ]);
  });

  it("reads the last attempt: a late relaunch puts the next launch out of order", () => {
    expect(startsOutOfOrder([entry(1, "2026-12-11T10:01:00Z", "2026-12-11T12:00:00Z"), entry(2, "2026-12-11T10:02:00Z")])).toEqual([
      { rank: 2, startedAt: "2026-12-11T10:02:00Z", previousRank: 1, previousStartedAt: "2026-12-11T12:00:00Z" },
    ]);
  });
});
