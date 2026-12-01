import { describe, expect, it } from "bun:test";
import { formatQueueTimestamp, oldestQueueHours } from "@/lib/queue";

describe("formatQueueTimestamp", () => {
  it("formats UTC without fractional seconds", () => {
    expect(formatQueueTimestamp(new Date("2025-04-02T15:04:05.123Z"))).toBe(
      "2025-04-02T15:04:05Z",
    );
  });

  it("rounds nothing when milliseconds are zero", () => {
    expect(formatQueueTimestamp(new Date("2025-04-02T15:04:05.000Z"))).toBe(
      "2025-04-02T15:04:05Z",
    );
  });
});

describe("oldestQueueHours", () => {
  const now = new Date("2026-11-04T12:00:00Z");

  it("returns 0 when the queue is empty", () => {
    expect(oldestQueueHours(null, now)).toBe(0);
  });

  it("counts whole hours elapsed", () => {
    expect(oldestQueueHours(new Date("2026-11-04T02:30:00Z"), now)).toBe(9);
    expect(oldestQueueHours(new Date("2026-11-04T02:00:00Z"), now)).toBe(10);
  });

  it("clamps clock skew to zero", () => {
    expect(oldestQueueHours(new Date("2026-11-04T12:30:00Z"), now)).toBe(0);
  });
});
