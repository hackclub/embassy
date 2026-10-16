import { beforeEach, describe, expect, mock, test } from "bun:test";

let project: { id: string; hackatimeProjects: string[]; unclaimedSeconds: number; updateCalls: Array<Record<string, unknown>> } | null;
let readKind: "ok" | "expired" | "unavailable";
let priorClaims: number[];
let created: Array<Record<string, unknown>>;
let linked: { hackatimeUid: string; accessToken: string } | null;
let total: Map<string, number> | null;
let archivedNames: string[];

function sumClaims() {
  return priorClaims.reduce((sum, seconds) => sum + seconds, 0);
}

const tx = {
  $queryRaw: async () => [],
  project: {
    findUnique: async () => project,
    update: async ({ data }: { data: Record<string, unknown> }) => {
      const inc = data.unclaimedSeconds as
        | number
        | { increment?: number }
        | undefined;
      if (typeof inc === "number") project!.unclaimedSeconds = inc;
      else if (typeof inc?.increment === "number") project!.unclaimedSeconds += inc.increment;
      project!.updateCalls.push(data);
      return project;
    },
  },
  journalEntry: {
    aggregate: async () => ({ _sum: { capturedSeconds: sumClaims() } }),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      created.push(data);
      return { id: `entry-${created.length}`, ...data };
    },
  },
};

const db = {
  project: {
    findFirst: async () => project,
    findUnique: async () => project,
    update: async ({ data }: { data: Record<string, unknown> }) => {
      if (typeof data.unclaimedSeconds === "number") project!.unclaimedSeconds = data.unclaimedSeconds;
      project!.updateCalls.push(data);
      return project;
    },
  },
  journalEntry: { aggregate: async () => ({ _sum: { capturedSeconds: sumClaims() } }) },
  $transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(tx),
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linked,
  readTrackedTime: async (_token: string, names: string[]) => {
    if (readKind === "expired") return { kind: "expired" as const };
    if (readKind === "unavailable") return { kind: "unavailable" as const };
    const secs = total;
    if (secs === null) return { kind: "unavailable" as const };
    const missing = names.filter((n) => !secs.has(n) && !archivedNames.includes(n));
    const archived = names.filter((n) => archivedNames.includes(n));
    return { kind: "ok" as const, seconds: secs, missing, archived };
  },
}));

const { claimedSecondsForProject, saveJournalWithTime, sweepUnclaimedSecondsInTx, unjournaledSeconds, UNJOURNALED_WARN_SECONDS } =
  await import("./journal-time");

const input = {
  projectId: "p1",
  title: "Devlog",
  content: "Built the thing, twice.",
  entryDate: new Date("2026-09-17T00:00:00Z"),
  imageUrls: [] as string[],
};

beforeEach(() => {
  project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
  readKind = "ok";
  priorClaims = [];
  created = [];
  linked = { hackatimeUid: "ht-1", accessToken: "test-only" };
  total = new Map([["embassy", 3600]]);
  archivedNames = [];
});

describe("journal time claims", () => {
  test("the first journal claims the whole tracked total for the project", async () => {
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("claimed");
    expect(result.capturedSeconds).toBe(3600);
    expect(created).toHaveLength(1);
    expect(created[0]?.capturedSeconds).toBe(3600);
  });

  test("a later journal only claims what is new since the last claim", async () => {
    priorClaims = [3600];
    total = new Map([["embassy", 7200]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.capturedSeconds).toBe(3600);
    expect(result.claimStatus).toBe("claimed");
  });

  test("re-saving with nothing new claims zero rather than re-claiming", async () => {
    priorClaims = [7200, 1800];
    total = new Map([["embassy", 9000]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.capturedSeconds).toBe(0);
    expect(result.claimStatus).toBe("nothing-new");
  });

  test("Hackatime time that shrank never produces a negative claim", async () => {
    priorClaims = [10_800];
    total = new Map([["embassy", 7200]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.capturedSeconds).toBe(0);
    expect(result.claimStatus).toBe("nothing-new");
  });

  test("a Hackatime outage saves the journal without claiming, so the hours survive", async () => {
    total = null;
    const result = await saveJournalWithTime("maker", input);
    expect(result.capturedSeconds).toBeNull();
    expect(result.claimStatus).toBe("unavailable");
    expect(created).toHaveLength(1);
    expect(created[0]?.capturedSeconds).toBeNull();
  });

  test("an unlinked Hackatime account never claims", async () => {
    linked = null;
    const result = await saveJournalWithTime("maker", input);
    expect(result.capturedSeconds).toBeNull();
    expect(result.claimStatus).toBe("unlinked");
    expect(created).toHaveLength(1);
  });

  test("a project with no Hackatime link never claims", async () => {
    project = { id: "p1", hackatimeProjects: [], unclaimedSeconds: 0, updateCalls: [] };
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("no-project");
    expect(result.capturedSeconds).toBeNull();
  });

  test("a journal entry spanning linked projects claims their summed total", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy", "site"], unclaimedSeconds: 0, updateCalls: [] };
    total = new Map([["embassy", 3600], ["site", 1800]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("claimed");
    expect(result.capturedSeconds).toBe(5400);
  });

  test("someone else's project is refused", async () => {
    project = null;
    await expect(saveJournalWithTime("maker", input)).rejects.toThrow("Project not found.");
    expect(created).toHaveLength(0);
  });

  test("a name that isn't on the account claims nothing and says so", async () => {
    project = { id: "p1", hackatimeProjects: ["apex.fallout"], unclaimedSeconds: 0, updateCalls: [] };
    total = new Map([["apex.legend", 3600]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("unknown-projects");
    expect(result.missingProjects).toEqual(["apex.fallout"]);
    expect(result.capturedSeconds).toBeNull();
  });

  test("one bad name does not block the projects that do exist", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy", "typo"], unclaimedSeconds: 0, updateCalls: [] };
    total = new Map([["embassy", 3600]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("unknown-projects");
    expect(result.missingProjects).toEqual(["typo"]);
    expect(result.capturedSeconds).toBeNull();
  });

  test("time earned while the link was dead is claimed by the next entry", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 1800, updateCalls: [] };
    total = new Map([["embassy", 5400]]);
    const result = await saveJournalWithTime("maker", input);
    // 5400 total, 1800 already waiting: the entry ends up owning all of it, and
    // the sum across the project stays 5400 rather than counting the bucket twice.
    expect(result.capturedSeconds).toBe(5400);
    expect(result.claimStatus).toBe("claimed");
  });

  test("the backlog bucket is drained, never claimed twice", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 1800, updateCalls: [] };
    total = new Map([["embassy", 5400]]);
    await saveJournalWithTime("maker", input);
    expect(project!.unclaimedSeconds).toBe(0);
    expect(project!.updateCalls).toEqual([{ unclaimedSeconds: 0 }]);
  });

  test("an expired link claims nothing and says the link expired", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 900, updateCalls: [] };
    readKind = "expired";
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("expired");
    expect(result.capturedSeconds).toBeNull();
    // The backlog stays put rather than being burned on a read that failed.
    expect(project!.unclaimedSeconds).toBe(900);
  });

  test("claimed total is the sum of every measured entry", async () => {
    priorClaims = [3600, 0, 1800];
    expect(await claimedSecondsForProject("maker", "p1")).toBe(5400);
  });

  test("an archived project reports archived-projects, not unknown", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    total = new Map();
    archivedNames = ["embassy"];
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("archived-projects");
    expect(result.missingProjects).toEqual(["embassy"]);
    expect(result.capturedSeconds).toBeNull();
  });
});

describe("unjournaled gap for the submit warning", () => {
  test("the gap is tracked time minus what journals claimed", () => {
    expect(unjournaledSeconds(7200, 3600)).toBe(3600);
  });

  test("a fully journaled total leaves no gap", () => {
    expect(unjournaledSeconds(3600, 3600)).toBe(0);
  });

  test("a shrunken total never goes negative", () => {
    expect(unjournaledSeconds(1000, 2000)).toBe(0);
  });

  test("the warning threshold is fifteen minutes", () => {
    expect(UNJOURNALED_WARN_SECONDS).toBe(900);
  });
});

describe("transactional sweep for submit", () => {
  test("sweeps the backlog into the bucket inside the transaction", async () => {
    priorClaims = [3600];
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    const swept = await sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", 7200);
    expect(swept).toBe(3600);
    expect(project!.unclaimedSeconds).toBe(3600);
  });

  test("a fully-claimed total sweeps nothing", async () => {
    priorClaims = [7200];
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    const swept = await sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", 7200);
    expect(swept).toBe(0);
    expect(project!.updateCalls).toHaveLength(0);
  });

  test("an unverifiable total refuses loudly instead of recording low hours", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    await expect(sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", NaN)).rejects.toThrow(
      /Couldn't verify/,
    );
    expect(project!.updateCalls).toHaveLength(0);
  });

  test("a negative total refuses loudly", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    await expect(sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", -5)).rejects.toThrow(
      /Couldn't verify/,
    );
  });
});
