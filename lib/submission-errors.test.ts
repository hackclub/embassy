import { describe, expect, it, test } from "bun:test";
import {
  archivedHackatimeError,
  formatShortHours,
  missingHackatimeError,
  UNJOURNALED_TIME_CODE,
  unjournaledTimeError,
} from "./submission-errors";

describe("missingHackatimeError", () => {
  it("names the missing project and carries a machine-readable code", () => {
    const result = missingHackatimeError(["apex.fallout"]);
    expect(result.code).toBe("hackatime-missing");
    expect(result.error).toContain("apex.fallout");
  });

  it("tells the maker where to fix it, not just to fix it", () => {
    const result = missingHackatimeError(["apex.fallout"]);
    expect(result.error).toMatch(/Edit/i);
  });

  it("hints at the picker cache when a rename just happened", () => {
    const result = missingHackatimeError(["GitPurge"]);
    expect(result.error).toMatch(/wait a minute/i);
  });
});

describe("archivedHackatimeError", () => {
  it("names the archived project and says unarchive, not re-pick", () => {
    const result = archivedHackatimeError(["GitPurge"]);
    expect(result.code).toBe("hackatime-archived");
    expect(result.error).toContain("GitPurge");
    expect(result.error).toMatch(/Unarchive/i);
    expect(result.error).not.toMatch(/isn't on your Hackatime account/);
  });
});

describe("formatShortHours", () => {
  test("zero reads as zero, matching the card", () => {
    expect(formatShortHours(0)).toBe("0h");
  });

  test("seconds under a minute say so", () => {
    expect(formatShortHours(30)).toBe("under a minute");
  });

  test("minutes read as minutes", () => {
    expect(formatShortHours(900)).toBe("15m");
  });

  test("whole hours read as hours", () => {
    expect(formatShortHours(7200)).toBe("2h");
  });

  test("mixed hours and minutes read in full", () => {
    expect(formatShortHours(5400)).toBe("1h 30m");
  });
});

describe("unjournaledTimeError", () => {
  test("it carries the unjournaled-time code and both figures", () => {
    const built = unjournaledTimeError(3600, 5400);
    expect(built.code).toBe(UNJOURNALED_TIME_CODE);
    expect(built.journaledSeconds).toBe(3600);
    expect(built.unjournaledSeconds).toBe(5400);
    expect(built.error).toContain("1h");
    expect(built.error).toContain("1h 30m");
  });

  test("it states that only journaled time counts", () => {
    const built = unjournaledTimeError(0, 3600);
    expect(built.error).toContain("Only journaled time counts toward review.");
    expect(built.error).toContain("0h");
  });
});
