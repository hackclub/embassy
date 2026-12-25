import { expect, mock, test } from "bun:test";

const coded = new Map([
  ["2026-12-21", 3600],
  ["2026-12-22", 3600],
  ["2026-12-24", 3600],
]);
mock.module("@/lib/hackatime-days", () => ({
  querySecondsByUserDay: async () => new Map([["maker", coded]]),
  queryUserSecondsByDay: async () => coded,
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    user: { findMany: async () => [{ id: "maker", slackId: null }] },
    streakFreeze: { findMany: async () => [{ userId: "maker", day: "2026-12-23" }] },
  },
}));
mock.module("@/lib/viewerNames", () => ({
  nameSelectFor: () => ({}),
  slackNamesFor: async () => new Map(),
}));

const { getRaffleEntries } = await import("./raffle.service");

test("a freeze keeps the raffle tickets earned before the missed day", async () => {
  const entries = await getRaffleEntries(new Date("2026-12-24T23:59:59Z"));
  expect(entries).toMatchObject([{ userId: "maker", tickets: 3 }]);
});
