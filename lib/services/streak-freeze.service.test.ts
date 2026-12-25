import { describe, expect, it } from "bun:test";
import { deservesFreeFreeze, freezeWindow } from "./streak-freeze.service";

describe("freeze window", () => {
  it("covers today and yesterday in UTC", () => {
    const now = new Date("2026-11-04T23:30:00.000Z");
    expect(freezeWindow(now)).toEqual(["2026-11-04", "2026-11-03"]);
  });
});

describe("free freeze", () => {
  const qualifying = (...days: string[]) => new Set(days);

  it("saves a streak that broke yesterday", () => {
    expect(
      deservesFreeFreeze(qualifying("2026-11-01", "2026-11-02"), "2026-11-03"),
    ).toBe(true);
  });

  it("does nothing when yesterday already counted", () => {
    expect(
      deservesFreeFreeze(qualifying("2026-11-02", "2026-11-03"), "2026-11-03"),
    ).toBe(false);
  });

  it("saves a streak again when the day before was frozen", () => {
    expect(
      deservesFreeFreeze(
        qualifying("2026-11-01", "2026-11-02"),
        "2026-11-05",
        new Set(["2026-11-03", "2026-11-04"]),
      ),
    ).toBe(true);
  });

  it("does not bring back a streak that ended before the frozen day", () => {
    expect(
      deservesFreeFreeze(
        qualifying("2026-11-01"),
        "2026-11-04",
        new Set(["2026-11-03"]),
      ),
    ).toBe(false);
  });

  it("does nothing for someone with no streak to save", () => {
    expect(deservesFreeFreeze(qualifying("2026-10-01"), "2026-11-03")).toBe(
      false,
    );
  });
});
