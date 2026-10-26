import { beforeEach, describe, expect, mock, test } from "bun:test";

type DayRow = {
  id?: string;
  userId: string;
  hackatimeUid: string;
  day: string;
  seconds: number;
};

type UserRow = { id: string; hackatimeUid: string | null };

let linked: { hackatimeUid: string; accessToken: string } | null;
let hours: Map<string, number | null>;
let rows: DayRow[];
let users: UserRow[];
let claims: { userId: string; name: string }[];
let journalEntries: { userId: string; entryDate: Date }[];
let fetchCalls: string[];
let lastClaimNames: string[] | null;
let lastQuery: { text: string; params: unknown[] } | null;

class FakePool {
  async query(text: string, params: unknown[] = []) {
    lastQuery = { text, params };
    if (text.trimStart().startsWith("INSERT")) {
      const [id, userId, hackatimeUid, day, seconds] = params as [
        string,
        string,
        string,
        string,
        number,
      ];
      const existing = rows.find((row) => row.userId === userId && row.day === day);
      if (existing) {
        existing.hackatimeUid = hackatimeUid;
        existing.seconds = seconds;
      } else {
        rows.push({ id, userId, hackatimeUid, day, seconds });
      }
      return { rows: [] };
    }
    if (text.includes('FROM "User"')) {
      const wanted = users.filter((user) => user.hackatimeUid !== null);
      const includeUid = text.includes('"hackatimeUid"');
      return {
        rows: wanted.map((user) =>
          includeUid
            ? { id: user.id, hackatimeUid: user.hackatimeUid }
            : { id: user.id },
        ),
      };
    }
    if (text.includes('FROM "HackatimeDay"')) {
      if (text.includes('"userId" = $1')) {
        const [userId, days] = params as [string, string[]];
        return {
          rows: rows
            .filter((row) => row.userId === userId && days.includes(row.day))
            .map((row) => ({ day: row.day, hackatimeUid: row.hackatimeUid })),
        };
      }
      const [since, userIds] = params as [string, string[]];
      return {
        rows: rows
          .filter((row) => row.day >= since && userIds.includes(row.userId))
          .map((row) => ({
            userId: row.userId,
            hackatimeUid: row.hackatimeUid,
            day: row.day,
            seconds: row.seconds,
          })),
      };
    }
    if (text.includes('FROM "ProjectHackatimeClaim"')) {
      const [userId] = params as [string];
      const names = [
        ...new Set(
          claims.filter((claim) => claim.userId === userId).map((claim) => claim.name),
        ),
      ];
      return { rows: names.map((name) => ({ name })) };
    }
    if (text.includes('FROM "JournalEntry"')) {
      if (text.includes("ANY")) {
        const [userIds] = params as [string[]];
        return {
          rows: journalEntries
            .filter((entry) => userIds.includes(entry.userId))
            .map((entry) => ({ userId: entry.userId, entryDate: entry.entryDate })),
        };
      }
      const [userId, start, end] = params as [string, string, string];
      return {
        rows: journalEntries
          .filter(
            (entry) =>
              entry.userId === userId &&
              entry.entryDate.toISOString() >= start &&
              entry.entryDate.toISOString() < end,
          )
          .map(() => ({ found: 1 })),
      };
    }
    throw new Error(`unexpected sql: ${text}`);
  }

  async end() {
    return undefined;
  }
}

mock.module("pg", () => ({ Pool: FakePool }));
mock.module("@/lib/hackatime", () => ({
  getLinkedAccount: async () => linked,
  fetchClaimedDaySeconds: async (_token: string, names: string[], day: string) => {
    if (names.length === 0) return 0;
    fetchCalls.push(day);
    lastClaimNames = names;
    return hours.has(day) ? hours.get(day)! : 0;
  },
}));

const {
  dayKeysBetween,
  hasJournalDay,
  journaledDayKeysByUser,
  querySecondsByUserDay,
  syncHackatimeDays,
  syncUserHackatimeDays,
} = await import("./hackatime-days");

const NOW = new Date("2026-10-23T12:00:00.000Z");

beforeEach(() => {
  linked = { hackatimeUid: "123", accessToken: "test-only" };
  hours = new Map();
  rows = [];
  users = [{ id: "u1", hackatimeUid: "123" }];
  claims = [{ userId: "u1", name: "hub" }];
  journalEntries = [];
  fetchCalls = [];
  lastClaimNames = null;
  lastQuery = null;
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
    expect(rows).toEqual([]);
  });

  test("sums only the user's claimed projects and calls nothing with no claims", async () => {
    claims = [{ userId: "u1", name: "hub" }];
    hours.set("2026-10-21", 3600);
    const result = await syncUserHackatimeDays("u1", {
      since: "2026-10-21",
      now: NOW,
    });
    expect(lastClaimNames).toEqual(["hub"]);
    expect(result).toEqual({ fetched: 3, failed: 0, skipped: false });
    expect(rows.find((row) => row.day === "2026-10-21")?.seconds).toBe(3600);

    claims = [];
    fetchCalls = [];
    rows = [];
    const noClaims = await syncUserHackatimeDays("u1", {
      since: "2026-10-21",
      now: NOW,
    });
    expect(noClaims).toEqual({ fetched: 3, failed: 0, skipped: false });
    expect(fetchCalls).toEqual([]);
    expect(rows.every((row) => row.seconds === 0)).toBe(true);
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
    expect(lastQuery?.text).toContain('FROM "HackatimeDay"');
    expect(lastQuery?.text).toContain('"day" >= $1');
    expect(lastQuery?.text).toContain('"userId" = ANY($2)');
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

describe("journaledDayKeysByUser", () => {
  test("maps entry dates to UTC day keys per user", async () => {
    journalEntries = [
      { userId: "u1", entryDate: new Date("2026-10-20T23:59:00.000Z") },
      { userId: "u1", entryDate: new Date("2026-10-21T00:01:00.000Z") },
      { userId: "u2", entryDate: new Date("2026-10-21T12:00:00.000Z") },
    ];
    const byUser = await journaledDayKeysByUser(["u1", "u2"]);
    expect(byUser.get("u1")).toEqual(new Set(["2026-10-20", "2026-10-21"]));
    expect(byUser.get("u2")).toEqual(new Set(["2026-10-21"]));
    expect(lastQuery?.text).toContain('FROM "JournalEntry"');
  });

  test("rules out a user with no journal entries once a map is requested", async () => {
    journalEntries = [{ userId: "u1", entryDate: new Date("2026-10-21T00:00:00.000Z") }];
    const byUser = await journaledDayKeysByUser(["u1", "u2"]);
    expect(byUser.get("u1")?.size).toBe(1);
    expect(byUser.has("u2")).toBe(false);
  });
});

describe("hasJournalDay", () => {
  test("answers true only for a journal entry inside the day window", async () => {
    journalEntries = [
      { userId: "u1", entryDate: new Date("2026-10-20T23:59:59.000Z") },
      { userId: "u1", entryDate: new Date("2026-10-21T00:00:00.000Z") },
    ];
    expect(await hasJournalDay("u1", "2026-10-20")).toBe(true);
    expect(await hasJournalDay("u1", "2026-10-21")).toBe(true);
    expect(await hasJournalDay("u1", "2026-10-22")).toBe(false);
  });
});