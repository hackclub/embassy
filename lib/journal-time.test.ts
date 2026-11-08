import { beforeEach, describe, expect, mock, test } from "bun:test";

let project: {
  id: string;
  userId: string;
  hackatimeProjects: string[];
  hackatimeClaims?: { name: string }[];
  unclaimedSeconds: number;
  updateCalls: Array<Record<string, unknown>>;
} | null;
let readKind: "ok" | "expired" | "unavailable";
let priorClaims: number[];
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
  fetchClaimedDaySeconds: async () => 0,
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

const { claimedSecondsForProject, sweepUnclaimedSecondsInTx } = await import("./journal-time");

beforeEach(() => {
  project = { id: "p1", userId: "maker", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
  readKind = "ok";
  priorClaims = [];
  linked = { hackatimeUid: "ht-1", accessToken: "test-only" };
  total = new Map([["embassy", 3600]]);
  archivedNames = [];
});

describe("claimed seconds", () => {
  test("claimed total is the sum of every measured entry", async () => {
    priorClaims = [3600, 0, 1800];
    expect(await claimedSecondsForProject("maker", "p1")).toBe(5400);
  });
});

describe("transactional sweep for submit", () => {
  test("sweeps the backlog into the bucket inside the transaction", async () => {
    priorClaims = [3600];
    project = { id: "p1", userId: "maker", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    const swept = await sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", 7200);
    expect(swept).toBe(3600);
    expect(project!.unclaimedSeconds).toBe(3600);
  });

  test("a fully-claimed total sweeps nothing", async () => {
    priorClaims = [7200];
    project = { id: "p1", userId: "maker", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    const swept = await sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", 7200);
    expect(swept).toBe(0);
    expect(project!.updateCalls).toHaveLength(0);
  });

  test("an unverifiable total refuses loudly instead of recording low hours", async () => {
    project = { id: "p1", userId: "maker", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    await expect(sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", NaN)).rejects.toThrow(
      /Couldn't verify/,
    );
    expect(project!.updateCalls).toHaveLength(0);
  });

  test("a negative total refuses loudly", async () => {
    project = { id: "p1", userId: "maker", hackatimeProjects: ["embassy"], unclaimedSeconds: 0, updateCalls: [] };
    await expect(sweepUnclaimedSecondsInTx(tx as never, "maker", "p1", -5)).rejects.toThrow(
      /Couldn't verify/,
    );
  });
});
