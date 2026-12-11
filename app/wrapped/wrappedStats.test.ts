import { describe, expect, it } from "bun:test";
import {
  minRankedForPercent,
  pickPersona,
  summariseWrapped,
  topPercentOf,
  type WrappedInput,
  type WrappedOrderRow,
  type WrappedShipRow,
  type WrappedStats,
} from "./wrappedStats";

const hour = 3600;
let nextId = 0;

function input(overrides: Partial<WrappedInput> = {}): WrappedInput {
  return {
    days: [],
    ships: [],
    projectsStarted: 0,
    journalEntries: [],
    stampsEarned: 0,
    orders: [],
    votes: 0,
    referrals: 0,
    usersAhead: null,
    usersRanked: null,
    ...overrides,
  };
}

function row(overrides: Partial<WrappedShipRow> = {}): WrappedShipRow {
  nextId += 1;
  return {
    id: `ship-${nextId}`,
    status: "ACCEPTED",
    projectId: null,
    ariApprovedHours: null,
    hackatimeHours: null,
    creditsAwarded: null,
    projectTitle: null,
    ...overrides,
  };
}

function order(overrides: Partial<WrappedOrderRow> = {}): WrappedOrderRow {
  return {
    itemName: "sticker",
    quantity: 1,
    creditsSpent: 5,
    status: "FULFILLED",
    ...overrides,
  };
}

function consecutiveDays(count: number, seconds: number) {
  return Array.from({ length: count }, (_, index) => ({
    day: `2026-03-${String(index + 1).padStart(2, "0")}`,
    seconds,
  }));
}

function personaStats(overrides: {
  approved?: number;
  longestStreak?: number;
  journalEntries?: number;
  orders?: number;
}): Omit<WrappedStats, "persona"> {
  const base: Omit<WrappedStats, "persona"> = summariseWrapped(input());
  return {
    ...base,
    ships: { ...base.ships, approved: overrides.approved ?? 0 },
    longestStreak: overrides.longestStreak ?? 0,
    journalEntries: overrides.journalEntries ?? 0,
    orders: overrides.orders ?? 0,
  };
}

describe("summariseWrapped", () => {
  it("returns zeros and nulls with no input", () => {
    expect(summariseWrapped(input())).toEqual({
      loggedHours: 0,
      activeDays: 0,
      longestStreak: 0,
      busiestDay: null,
      favouriteWeekday: null,
      monthlyHours: [],
      ships: { hours: 0, projects: 0, approved: 0, stamps: 0 },
      topProject: null,
      projectsStarted: 0,
      journalEntries: 0,
      journalWords: 0,
      stampsEarned: 0,
      stampsSpent: 0,
      orders: 0,
      favouriteItem: null,
      votes: 0,
      referrals: 0,
      topPercent: null,
      persona: "explorer",
    });
  });

  it("rounds logged hours to one decimal", () => {
    const stats = summariseWrapped(input({ days: [{ day: "2026-03-01", seconds: 5400 + 100 }] }));
    expect(stats.loggedHours).toBe(1.5);
  });

  it("ignores zero, negative and NaN days for active days", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-03-01", seconds: 0 },
          { day: "2026-03-02", seconds: -600 },
          { day: "2026-03-03", seconds: Number.NaN },
          { day: "2026-03-04", seconds: 600 },
        ],
      }),
    );
    expect(stats.activeDays).toBe(1);
    expect(stats.loggedHours).toBe(0.2);
  });

  it("picks the busiest day by seconds", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-03-01", seconds: hour },
          { day: "2026-03-02", seconds: 3 * hour },
          { day: "2026-03-03", seconds: 2 * hour },
        ],
      }),
    );
    expect(stats.busiestDay).toEqual({ day: "2026-03-02", hours: 3 });
  });

  it("gives busiest day ties to the earlier day", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-03-05", seconds: 2 * hour },
          { day: "2026-03-02", seconds: 2 * hour },
          { day: "2026-03-09", seconds: 2 * hour },
        ],
      }),
    );
    expect(stats.busiestDay?.day).toBe("2026-03-02");
  });

  it("uses the UTC weekday and sums across weeks for the favourite weekday", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-07-13", seconds: hour },
          { day: "2026-07-20", seconds: hour },
          { day: "2026-07-14", seconds: 1.5 * hour },
        ],
      }),
    );
    expect(stats.favouriteWeekday).toEqual({ weekday: "Monday", hours: 2 });
  });

  it("sorts monthly hours ascending by month", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-05-02", seconds: hour },
          { day: "2026-03-10", seconds: 2 * hour },
          { day: "2026-03-11", seconds: hour },
          { day: "2025-12-31", seconds: 4 * hour },
        ],
      }),
    );
    expect(stats.monthlyHours).toEqual([
      { month: "2025-12", hours: 4 },
      { month: "2026-03", hours: 3 },
      { month: "2026-05", hours: 1 },
    ]);
  });

  it("counts the longest streak from consecutive days of at least an hour", () => {
    const stats = summariseWrapped(
      input({
        days: [
          { day: "2026-03-01", seconds: hour },
          { day: "2026-03-02", seconds: hour },
          { day: "2026-03-03", seconds: hour - 1 },
          { day: "2026-03-04", seconds: hour },
          { day: "2026-03-05", seconds: hour },
          { day: "2026-03-06", seconds: hour },
        ],
      }),
    );
    expect(stats.longestStreak).toBe(3);
  });

  it("sums accepted ship hours per project for the top project", () => {
    const stats = summariseWrapped(
      input({
        ships: [
          row({ projectId: "a", projectTitle: "alpha", hackatimeHours: 2 }),
          row({ projectId: "a", projectTitle: "alpha", ariApprovedHours: 3, hackatimeHours: 9 }),
          row({ projectId: "b", projectTitle: "beta", hackatimeHours: 4 }),
          row({ projectId: "c", projectTitle: "gamma", status: "REJECTED", hackatimeHours: 50 }),
        ],
      }),
    );
    expect(stats.topProject).toEqual({ title: "alpha", hours: 5 });
  });

  it("falls back to an untitled project title", () => {
    const stats = summariseWrapped(input({ ships: [row({ hackatimeHours: 2 })] }));
    expect(stats.topProject).toEqual({ title: "untitled project", hours: 2 });
  });

  it("has no top project when every hour is zero", () => {
    const stats = summariseWrapped(
      input({
        ships: [row({ projectTitle: "empty" }), row({ ariApprovedHours: 0, hackatimeHours: 5 })],
      }),
    );
    expect(stats.topProject).toBeNull();
  });

  it("excludes cancelled orders from totals and the favourite item", () => {
    const stats = summariseWrapped(
      input({
        orders: [
          order({ itemName: "hoodie", quantity: 10, creditsSpent: 100, status: "CANCELLED" }),
          order({ itemName: "sticker", quantity: 2, creditsSpent: 10 }),
          order({ itemName: "sticker", quantity: 1, creditsSpent: 5 }),
          order({ itemName: "mug", quantity: 2, creditsSpent: 20 }),
        ],
      }),
    );
    expect(stats.orders).toBe(3);
    expect(stats.stampsSpent).toBe(35);
    expect(stats.favouriteItem).toBe("sticker");
  });

  it("has no favourite item without orders", () => {
    const stats = summariseWrapped(input({ orders: [order({ status: "CANCELLED" })] }));
    expect(stats.favouriteItem).toBeNull();
    expect(stats.orders).toBe(0);
  });

  it("counts whitespace separated journal words", () => {
    const stats = summariseWrapped(
      input({
        journalEntries: [
          { content: "  built the   thing\nand it works " },
          { content: "   \n\t " },
          { content: "" },
          { content: "one" },
        ],
      }),
    );
    expect(stats.journalEntries).toBe(4);
    expect(stats.journalWords).toBe(7);
  });

  it("gives no top percent when the user logged no time", () => {
    const stats = summariseWrapped(input({ usersAhead: 0, usersRanked: 100 }));
    expect(stats.topPercent).toBeNull();
  });

  it("gives a top percent when the user logged time", () => {
    const stats = summariseWrapped(
      input({ days: [{ day: "2026-03-01", seconds: hour }], usersAhead: 0, usersRanked: 100 }),
    );
    expect(stats.topPercent).toBe(1);
  });
});

describe("topPercentOf", () => {
  it("is null when either input is missing", () => {
    expect(topPercentOf(null, 100)).toBeNull();
    expect(topPercentOf(0, null)).toBeNull();
  });

  it("is null below the minimum ranked users", () => {
    expect(topPercentOf(0, minRankedForPercent - 1)).toBeNull();
    expect(topPercentOf(0, minRankedForPercent)).toBe(5);
  });

  it("is null when everyone is ahead", () => {
    expect(topPercentOf(100, 100)).toBeNull();
    expect(topPercentOf(150, 100)).toBeNull();
  });

  it("converts rank to a percentile", () => {
    expect(topPercentOf(0, 100)).toBe(1);
    expect(topPercentOf(49, 100)).toBe(50);
  });

  it("hides the percentile outside the top half", () => {
    expect(topPercentOf(50, 100)).toBeNull();
    expect(topPercentOf(99, 100)).toBeNull();
  });

  it("never goes below one", () => {
    expect(topPercentOf(0, 10000)).toBe(1);
  });
});

describe("pickPersona", () => {
  it("prefers shipper over everything", () => {
    const stats = personaStats({ approved: 3, longestStreak: 20, journalEntries: 20, orders: 5 });
    expect(pickPersona(stats)).toBe("shipper");
  });

  it("prefers marathoner over journaler and shopper", () => {
    const stats = personaStats({ approved: 2, longestStreak: 14, journalEntries: 20, orders: 5 });
    expect(pickPersona(stats)).toBe("marathoner");
  });

  it("prefers journaler over shopper", () => {
    const stats = personaStats({ longestStreak: 13, journalEntries: 10, orders: 5 });
    expect(pickPersona(stats)).toBe("journaler");
  });

  it("picks shopper with three orders", () => {
    expect(pickPersona(personaStats({ journalEntries: 9, orders: 3 }))).toBe("shopper");
  });

  it("falls back to explorer", () => {
    expect(pickPersona(personaStats({ orders: 2 }))).toBe("explorer");
  });

  it("is chosen by summariseWrapped from a long streak", () => {
    const stats = summariseWrapped(input({ days: consecutiveDays(14, hour) }));
    expect(stats.longestStreak).toBe(14);
    expect(stats.persona).toBe("marathoner");
  });
});
