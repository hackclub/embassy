import { beforeEach, describe, expect, mock, test } from "bun:test";

let project: { id: string; hackatimeProjects: string[] } | null;
let priorClaims: number[];
let created: Array<Record<string, unknown>>;
let linked: { hackatimeUid: string; accessToken: string } | null;
let total: Map<string, number> | null;

function sumClaims() {
  return priorClaims.reduce((sum, seconds) => sum + seconds, 0);
}

const tx = {
  $queryRaw: async () => [],
  journalEntry: {
    aggregate: async () => ({ _sum: { capturedSeconds: sumClaims() } }),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      created.push(data);
      return { id: `entry-${created.length}`, ...data };
    },
  },
};

const db = {
  project: { findFirst: async () => project },
  journalEntry: { aggregate: async () => ({ _sum: { capturedSeconds: sumClaims() } }) },
  $transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(tx),
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linked,
  readTrackedTime: async (_token: string, names: string[]) => {
    const secs = total;
    if (secs === null) return { kind: "unavailable" as const };
    const missing = names.filter((n) => !secs.has(n));
    return { kind: "ok" as const, seconds: secs, missing };
  },
}));

const { claimedSecondsForProject, saveJournalWithTime } = await import("./journal-time");

const input = {
  projectId: "p1",
  title: "Devlog",
  content: "Built the thing, twice.",
  entryDate: new Date("2026-09-17T00:00:00Z"),
  imageUrls: [] as string[],
};

beforeEach(() => {
  project = { id: "p1", hackatimeProjects: ["embassy"] };
  priorClaims = [];
  created = [];
  linked = { hackatimeUid: "ht-1", accessToken: "test-only" };
  total = new Map([["embassy", 3600]]);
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
    project = { id: "p1", hackatimeProjects: [] };
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("no-project");
    expect(result.capturedSeconds).toBeNull();
  });

  test("a journal entry spanning linked projects claims their summed total", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy", "site"] };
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
    project = { id: "p1", hackatimeProjects: ["apex.fallout"] };
    total = new Map([["apex.legend", 3600]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("unknown-projects");
    expect(result.missingProjects).toEqual(["apex.fallout"]);
    expect(result.capturedSeconds).toBeNull();
  });

  test("one bad name does not block the projects that do exist", async () => {
    project = { id: "p1", hackatimeProjects: ["embassy", "typo"] };
    total = new Map([["embassy", 3600]]);
    const result = await saveJournalWithTime("maker", input);
    expect(result.claimStatus).toBe("unknown-projects");
    expect(result.missingProjects).toEqual(["typo"]);
    expect(result.capturedSeconds).toBeNull();
  });

  test("claimed total is the sum of every measured entry", async () => {
    priorClaims = [3600, 0, 1800];
    expect(await claimedSecondsForProject("maker", "p1")).toBe(5400);
  });
});
