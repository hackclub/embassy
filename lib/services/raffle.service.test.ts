import { describe, expect, it } from "bun:test";
import { drawWinner, type RaffleEntry } from "./raffle.service";

const entries: RaffleEntry[] = [
  { userId: "a", name: "A", tickets: 10 },
  { userId: "b", name: "B", tickets: 3 },
  { userId: "c", name: "C", tickets: 1 },
];

describe("drawWinner", () => {
  it("throws when nobody is eligible", () => {
    expect(() => drawWinner([])).toThrow("No eligible makers.");
    expect(() =>
      drawWinner([{ userId: "x", name: "X", tickets: 0 }]),
    ).toThrow("No eligible makers.");
  });

  it("maps ticket 1 to the first entry and the last ticket to the last", () => {
    expect(drawWinner(entries, () => 0).winner.userId).toBe("a");
    expect(drawWinner(entries, () => 0).winningTicket).toBe(1);
    const last = drawWinner(entries, () => 0.9999);
    expect(last.winner.userId).toBe("c");
    expect(last.winningTicket).toBe(14);
  });

  it("weighs by streak: the boundary ticket falls to the heavier entry", () => {
    expect(drawWinner(entries, () => 9 / 14).winner.userId).toBe("a");
    expect(drawWinner(entries, () => 10 / 14).winner.userId).toBe("b");
  });

  it("reports the total so the draw stays auditable", () => {
    const result = drawWinner(entries, () => 0.5);
    expect(result.totalTickets).toBe(14);
    expect(result.winningTicket).toBeGreaterThanOrEqual(1);
    expect(result.winningTicket).toBeLessThanOrEqual(14);
  });
});
