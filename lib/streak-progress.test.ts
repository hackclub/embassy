import { describe, expect, it } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import {
  secondsUntilUtcMidnight,
  streakDayView,
  streakDaysLabel,
  streakWindowLabel,
} from "./streak-progress";

const hour = STREAK_DAY_SECONDS;

describe("streak day view", () => {
  it("fills a full hour and never more", () => {
    expect(streakDayView(hour / 2, new Date("2026-03-15T12:00:00Z")).pct).toBe(
      50,
    );
    expect(streakDayView(hour, new Date("2026-03-15T12:00:00Z")).pct).toBe(100);
    expect(streakDayView(hour * 3, new Date("2026-03-15T12:00:00Z")).pct).toBe(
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
      streakDayView(hour, new Date("2026-03-15T12:00:00Z")).doneLabel,
    ).toBe("1h");
    expect(
      streakDayView(hour + 5 * 60, new Date("2026-03-15T12:00:00Z")).doneLabel,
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

  it("ticks the countdown down as the clock advances, without a refetch", () => {
    const first = streakDayView(0, new Date("2026-03-15T12:00:00Z"));
    const oneMinuteLater = streakDayView(0, new Date("2026-03-15T12:01:00Z"));
    expect(first.timeLeftLabel).toBe("12h");
    expect(oneMinuteLater.timeLeftLabel).toBe("11h 59m");
  });
});

describe("seconds until utc midnight", () => {
  it("rolls over at the utc day boundary", () => {
    expect(secondsUntilUtcMidnight(new Date("2026-03-15T23:59:59Z"))).toBe(1);
    expect(secondsUntilUtcMidnight(new Date("2026-03-16T00:00:00Z"))).toBe(
      86400,
    );
  });

  it("ignores the local offset of the instant", () => {
    const lateInTokyo = new Date("2026-03-15T23:30:00+09:00");
    expect(secondsUntilUtcMidnight(lateInTokyo)).toBe(9.5 * 3600);
    const earlyInLosAngeles = new Date("2026-03-15T20:00:00-08:00");
    expect(secondsUntilUtcMidnight(earlyInLosAngeles)).toBe(20 * 3600);
  });

  it("handles month, year and leap day edges", () => {
    expect(secondsUntilUtcMidnight(new Date("2026-12-31T23:00:00Z"))).toBe(3600);
    expect(secondsUntilUtcMidnight(new Date("2028-02-28T12:00:00Z"))).toBe(
      12 * 3600,
    );
    expect(secondsUntilUtcMidnight(new Date("2028-02-29T18:00:00Z"))).toBe(
      6 * 3600,
    );
  });

  it("is not shifted by daylight saving changes", () => {
    expect(secondsUntilUtcMidnight(new Date("2026-03-08T12:00:00Z"))).toBe(
      12 * 3600,
    );
    expect(secondsUntilUtcMidnight(new Date("2026-11-01T12:00:00Z"))).toBe(
      12 * 3600,
    );
  });

  it("names the window it counts", () => {
    expect(streakWindowLabel).toBe("resets at midnight UTC");
  });
});

describe("streak days label", () => {
  it("pluralises a single day", () => {
    expect(streakDaysLabel(0)).toBe("0 days");
    expect(streakDaysLabel(1)).toBe("1 day");
    expect(streakDaysLabel(9)).toBe("9 days");
  });

  it("keeps bad input at zero", () => {
    expect(streakDaysLabel(Number.NaN)).toBe("0 days");
    expect(streakDaysLabel(-4)).toBe("0 days");
  });
});

describe("streak remaining label", () => {
  it("labels the time remaining to the goal", () => {
    const now = new Date("2026-03-15T12:00:00Z");
    expect(streakDayView(20 * 60, now).remainingLabel).toBe("40m");
    expect(streakDayView(0, now).remainingLabel).toBe("1h");
    expect(streakDayView(hour * 2, now).remainingLabel).toBe("0m");
  });
});
