import { describe, expect, it } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { streakDayView } from "./streak-progress";

const HOUR = STREAK_DAY_SECONDS;

describe("streak day view", () => {
  it("fills a full hour and never more", () => {
    expect(streakDayView(HOUR / 2, new Date("2026-03-15T12:00:00Z")).pct).toBe(
      50,
    );
    expect(streakDayView(HOUR, new Date("2026-03-15T12:00:00Z")).pct).toBe(100);
    expect(streakDayView(HOUR * 3, new Date("2026-03-15T12:00:00Z")).pct).toBe(
      100,
    );
  });

  it("keeps bad input at zero", () => {
    expect(
      streakDayView(Number.NaN, new Date("2026-03-15T12:00:00Z")).pct,
    ).toBe(0);
    expect(streakDayView(-500, new Date("2026-03-15T12:00:00Z")).pct).toBe(0);
  });

  it("labels the time done in hours and minutes", () => {
    expect(streakDayView(0, new Date("2026-03-15T12:00:00Z")).doneLabel).toBe(
      "0m",
    );
    expect(
      streakDayView(45 * 60, new Date("2026-03-15T12:00:00Z")).doneLabel,
    ).toBe("45m");
    expect(
      streakDayView(HOUR, new Date("2026-03-15T12:00:00Z")).doneLabel,
    ).toBe("1h");
    expect(
      streakDayView(HOUR + 5 * 60, new Date("2026-03-15T12:00:00Z")).doneLabel,
    ).toBe("1h 5m");
  });

  it("counts down to the next UTC midnight", () => {
    expect(
      streakDayView(0, new Date("2026-03-15T12:00:00Z")).timeLeftLabel,
    ).toBe("12h");
    expect(
      streakDayView(0, new Date("2026-03-15T00:00:00Z")).timeLeftLabel,
    ).toBe("24h");
    expect(
      streakDayView(0, new Date("2026-03-15T23:59:00Z")).timeLeftLabel,
    ).toBe("1m");
  });

  it("labels the date in UTC so the streak day cannot shift", () => {
    expect(streakDayView(0, new Date("2026-03-15T23:59:59Z")).dateLabel).toBe(
      "Sun 15 Mar",
    );
    expect(streakDayView(0, new Date("2026-03-16T00:00:01Z")).dateLabel).toBe(
      "Mon 16 Mar",
    );
  });
});
