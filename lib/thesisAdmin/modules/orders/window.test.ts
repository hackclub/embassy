import { describe, expect, test } from "bun:test";
import { buildWindow, mondayOf, windowStart } from "./window";

const now = new Date("2026-12-16T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const hoursAfter = (date: Date, hours: number) =>
  new Date(date.getTime() + hours * 3_600_000);

describe("fulfilment window", () => {
  test("weeks start on monday in utc", () => {
    expect(mondayOf(now).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(mondayOf(new Date("2026-12-14T00:00:00Z")).toISOString()).toBe(
      "2026-12-14T00:00:00.000Z",
    );
    expect(windowStart(now, 4).toISOString()).toBe("2026-11-23T00:00:00.000Z");
  });

  test("open orders land in one bucket each and past target counts the old ones", () => {
    const result = buildWindow({
      now,
      weeks: 4,
      targetDays: 14,
      openCreatedAt: [0.5, 2.9, 3, 6, 13.9, 14, 29, 30, 45].map(daysAgo),
      placedAt: [],
      fulfilled: [],
    });
    expect(result.open.buckets.map((bucket) => bucket.count)).toEqual([
      2, 2, 1, 2, 2,
    ]);
    expect(result.open.count).toBe(9);
    expect(result.open.past_target).toBe(4);
    expect(result.open.oldest_at).toBe(daysAgo(45).toISOString());
    expect(result.open.buckets.at(-1)?.max_days).toBeNull();
  });

  test("wait times use only fulfilments inside the range", () => {
    const placed = daysAgo(8);
    const result = buildWindow({
      now,
      weeks: 4,
      targetDays: 14,
      openCreatedAt: [],
      placedAt: [placed],
      fulfilled: [
        { createdAt: placed, fulfilledAt: hoursAfter(placed, 10) },
        { createdAt: placed, fulfilledAt: hoursAfter(placed, 20) },
        { createdAt: placed, fulfilledAt: hoursAfter(placed, 30) },
        { createdAt: daysAgo(90), fulfilledAt: daysAgo(60) },
      ],
    });
    expect(result.fulfilled).toEqual({
      count: 3,
      median_hours: 20,
      p90_hours: 28,
    });
    expect(result.series).toHaveLength(4);
    expect(result.series.map((row) => row.week)).toEqual([
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
    expect(result.series[2]).toEqual({
      week: "2026-12-07",
      placed: 1,
      fulfilled: 3,
    });
  });

  test("an empty program answers zeros and null wait times", () => {
    const result = buildWindow({
      now,
      weeks: 12,
      targetDays: 7,
      openCreatedAt: [],
      placedAt: [],
      fulfilled: [],
    });
    expect(result.open).toMatchObject({
      count: 0,
      oldest_at: null,
      past_target: 0,
    });
    expect(result.fulfilled).toEqual({
      count: 0,
      median_hours: null,
      p90_hours: null,
    });
    expect(result.series).toHaveLength(12);
  });
});
