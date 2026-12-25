import { beforeEach, describe, expect, it, mock } from "bun:test";

const findFirst = mock(async (): Promise<{ id: string } | null> => null);
const update = mock(async (args: { where: { id: string } }) => ({ id: args.where.id }));

mock.module("@/lib/prisma", () => ({
  prisma: { raffleDraw: { findFirst, update } }
}));
mock.module("@/lib/hackatime-days", () => ({ querySecondsByUserDay: async () => new Map() }));
mock.module("@/lib/services/streak-freeze.service", () => ({
  freezeDaysByUser: async () => new Map()
}));
mock.module("@/lib/viewerNames", () => ({
  nameSelectFor: () => ({}),
  slackNamesFor: async () => new Map()
}));

const { drawWinner, publishRaffleDraw } = await import("./raffle.service");

const entries = [
  { userId: "a", name: "A", tickets: 1 },
  { userId: "b", name: "B", tickets: 3 }
];

describe("drawWinner", () => {
  it("rejects empty entries", () => {
    expect(() => drawWinner([])).toThrow("No eligible makers.");
  });

  it("picks the first entry at rand 0", () => {
    const result = drawWinner(entries, () => 0);
    expect(result.winner.userId).toBe("a");
    expect(result.winningTicket).toBe(1);
    expect(result.totalTickets).toBe(4);
  });

  it("picks the last entry just below 1", () => {
    const result = drawWinner(entries, () => 0.9999999);
    expect(result.winner.userId).toBe("b");
    expect(result.winningTicket).toBe(4);
  });

  it("weights by tickets", () => {
    expect(drawWinner(entries, () => 0.25).winner.userId).toBe("b");
    expect(drawWinner(entries, () => 0.24).winner.userId).toBe("a");
  });
});

describe("publishRaffleDraw", () => {
  beforeEach(() => {
    findFirst.mockClear();
    update.mockClear();
  });

  it("publishes the current open draft", async () => {
    findFirst.mockResolvedValueOnce({ id: "d1" });
    await publishRaffleDraw("d1");
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("refuses any other id", async () => {
    findFirst.mockResolvedValueOnce({ id: "d1" });
    await expect(publishRaffleDraw("d2")).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses when no draft is open", async () => {
    findFirst.mockResolvedValueOnce(null);
    await expect(publishRaffleDraw("d1")).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });
});
