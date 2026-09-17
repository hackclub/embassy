import { expect, test } from "bun:test";
import { advanceTicketCut } from "./ticketCut";

test("entering the middle or bottom does not start a cut", () => {
  expect(advanceTicketCut(null, 0.5)).toBeNull();
  expect(advanceTicketCut(null, 1)).toBeNull();
});

test("a cut starts at the top and progresses down the seam", () => {
  const start = advanceTicketCut(null, 0.05);
  expect(start).toBe(0.05);
  expect(advanceTicketCut(start, 0.5)).toBe(0.5);
  expect(advanceTicketCut(0.5, 0.96)).toBe(1);
});

test("moving upward cannot undo a cut", () => {
  expect(advanceTicketCut(0.6, 0.3)).toBe(0.6);
});

test("a completed cut stays complete", () => {
  expect(advanceTicketCut(1, 0)).toBe(1);
});
