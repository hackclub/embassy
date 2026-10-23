import { beforeEach, describe, expect, mock, test } from "bun:test";

type DayRow = {
  userId: string;
  hackatimeUid: string;
  day: string;
  seconds: number;
};

let linked: { hackatimeUid: string; accessToken: string } | null;
let hours: Map<string, number | null>;
let rows: DayRow[];
let users: Array<{ id: string; hackatimeUid: string | null }>;
let upserts: DayRow[];
let fetchCalls: string[];
let lastFindMany: Record<string, unknown> | null;
let lastUserFindMany: Record<string, unknown> | null;

const db = {
  hackatimeDay: {
    findMany: async (args: { where?: Record<string, unknown> }) => {
      lastFindMany = args.where ?? null;
      const where = args.where ?? {};
      const userId = where.userId as string | { in?: string[] } | undefined;
      const day = where.day as { in?: string[]; gte?: string } | undefined;
      return rows.filter((row) => {
        if (typeof userId === "string" && row.userId !== userId) return false;
        if (userId && typeof userId === "object" && userId.in && !userId.in.includes(row.userId)) {
          return false;
        }
        if (day?.in && !day.in.includes(row.day)) return false;
        if (day?.gte && row.day < day.gte) return false;
        return true;
      });
    },
    upsert: async (args: {
      where: { userId_day: { userId: string; day: string } };
      create: DayRow;
      update: { hackatimeUid: string; seconds: number };
    }) => {
      const { userId, day } = args.where.userId_day;
      const existing = rows.find((row) => row.userId === userId && row.day === day);
      if (existing) {
        existing.seconds = args.update.seconds;
        existing.hackatimeUid = args.update.hackatimeUid;
      } else {
        rows.push({ ...args.create });
      }
      upserts.push({
        userId,
        day,
        seconds: args.update.seconds,
        hackatimeUid: args.update.hackatimeUid,
      });
      return null;
    },
  },
  user: {
    findMany: async (args: { where?: Record<string, unknown> }) => {
      lastUserFindMany = args.where ?? null;
      const hackatimeUid = (args.where?.hackatimeUid as { not?: null } | undefined) ?? {};
      return hackatimeUid.not === null
        ? users.filter((user) => user.hackatimeUid !== null)
        : users;
    },
  },
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linked,
  fetchDayHours: async (_token: string, day: string) => {
    fetchCalls.push(day);
    return hours.has(day) ? hours.get(day)! : 0;
  },
}));

const { dayKeysBetween, querySecondsByUserDay, syncHackatimeDays, syncUserHackatimeDays } =
  await import("./hackatime-days");

const NOW = new Date("2026-10-23T12:00:00.000Z");

beforeEach(() => {
  linked = { hackatimeUid: "123", accessToken: "test-only" };
  hours = new Map();
  rows = [];
  users = [{ id: "u1", hackatimeUid: "123" }];
  upserts = [];
  fetchCalls = [];
  lastFindMany = null;
  lastUserFindMany = null;
});

describe("dayKeysBetween", () => {
  test("includes both ends", () => {
    expect(dayKeysBetween("2026-10-20", "2026-10-23")).toEqual([
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
    ]);
  });

  test("returns nothing for an invalid or reversed range", () => {
    expect(dayKeysBetween("not-a-date", "2026-10-23")).toEqual([]);
    expect(dayKeysBetween("2026-10-24", "2026-10-23")).toEqual([]);
  });
});

describe("syncUserHackatimeDays", () => {
  test("backfills every day since the start, including empty days", async () => {
    hours.set("2026-10-21", 3600);
    const result = await syncUserHackatimeDays("u1", {
      since: "2026-10-20",
      now: NOW,
    });

    expect(result).toEqual({ fetched: 4, failed: 0, skipped: false });
    expect(fetchCalls).toEqual(["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23"]);
    expect(rows.find((row) => row.day === "2026-10-20")?.seconds).toBe(0);
    expect(rows.find((row) => row.day === "2026-10-21")?.seconds).toBe(3600);
  });

  test("only refreshes today and yesterday once the history exists", async () => {
    rows = [
      { userId: "u1", hackatimeUid: "123", day: "2026-10-20", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-21", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-22", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-23", seconds: 0 },
    ];
    hours.set("2026-10-22", 7200);
    hours.set("2026-10-23", 1800);

    const result = await syncUserHackatimeDays("u1", {
      since: "2026-10-20",
      now: NOW,
    });

    expect(result.fetched).toBe(2);
    expect(fetchCalls).toEqual(["2026-10-22", "2026-10-23"]);
    expect(rows.find((row) => row.day === "2026-10-22")?.seconds).toBe(7200);
    expect(rows.find((row) => row.day === "2026-10-23")?.seconds).toBe(1800);
  });

  test("refetches days recorded under a previous Hackatime account", async () => {
    rows = [
      { userId: "u1", hackatimeUid: "old", day: "2026-10-20", seconds: 9999 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-21", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-22", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-23", seconds: 0 },
    ];
    hours.set("2026-10-20", 1800);

    await syncUserHackatimeDays("u1", { since: "2026-10-20", now: NOW });

    expect(fetchCalls).toContain("2026-10-20");
    const refetched = rows.find((row) => row.day === "2026-10-20");
    expect(refetched?.seconds).toBe(1800);
    expect(refetched?.hackatimeUid).toBe("123");
  });

  test("skips a user with no linked token", async () => {
    linked = null;
    const result = await syncUserHackatimeDays("u1", {
      since: "2026-10-20",
      now: NOW,
    });
    expect(result).toEqual({ fetched: 0, failed: 0, skipped: true });
    expect(fetchCalls).toEqual([]);
  });

  test("stops at the first unreadable day instead of hammering Hackatime", async () => {
    hours.set("2026-10-20", null);
    const result = await syncUserHackatimeDays("u1", {
      since: "2026-10-20",
      now: NOW,
    });
    expect(result).toEqual({ fetched: 0, failed: 1, skipped: false });
    expect(fetchCalls).toEqual(["2026-10-20"]);
    expect(upserts).toEqual([]);
  });
});

describe("syncHackatimeDays", () => {
  test("summarises every linked user", async () => {
    users = [
      { id: "u1", hackatimeUid: "123" },
      { id: "u2", hackatimeUid: "456" },
    ];
    linked = null;
    const result = await syncHackatimeDays({
      since: "2026-10-23",
      now: NOW,
      concurrency: 2,
    });
    expect(result).toEqual({ users: 2, fetched: 0, failed: 0, skipped: 2 });
  });
});

describe("querySecondsByUserDay", () => {
  test("groups rows by user and day", async () => {
    users = [
      { id: "u1", hackatimeUid: "123" },
      { id: "u2", hackatimeUid: "456" },
    ];
    rows = [
      { userId: "u1", hackatimeUid: "123", day: "2026-10-20", seconds: 0 },
      { userId: "u1", hackatimeUid: "123", day: "2026-10-21", seconds: 3600 },
      { userId: "u2", hackatimeUid: "456", day: "2026-10-21", seconds: 7200 },
    ];
    const byUser = await querySecondsByUserDay("2026-10-20");
    expect(byUser.get("u1")?.get("2026-10-21")).toBe(3600);
    expect(byUser.get("u2")?.get("2026-10-21")).toBe(7200);
    expect(lastFindMany).toMatchObject({
      day: { gte: "2026-10-20" },
      userId: { in: ["u1", "u2"] },
    });
    expect(lastUserFindMany).toMatchObject({ hackatimeUid: { not: null } });
  });

  test("ignores rows written for a different Hackatime account", async () => {
    rows = [
      { userId: "u1", hackatimeUid: "123", day: "2026-10-20", seconds: 3600 },
      { userId: "u1", hackatimeUid: "old", day: "2026-10-21", seconds: 9999 },
    ];
    const byUser = await querySecondsByUserDay("2026-10-20");
    expect(byUser.get("u1")?.get("2026-10-20")).toBe(3600);
    expect(byUser.get("u1")?.has("2026-10-21")).toBe(false);
  });

  test("skips users who have unlinked Hackatime", async () => {
    users = [
      { id: "u1", hackatimeUid: "123" },
      { id: "u2", hackatimeUid: null },
    ];
    rows = [
      { userId: "u1", hackatimeUid: "123", day: "2026-10-20", seconds: 3600 },
      { userId: "u2", hackatimeUid: "456", day: "2026-10-20", seconds: 7200 },
    ];
    const byUser = await querySecondsByUserDay("2026-10-20");
    expect(byUser.has("u1")).toBe(true);
    expect(byUser.has("u2")).toBe(false);
  });
});
