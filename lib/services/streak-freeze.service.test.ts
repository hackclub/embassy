import { describe, expect, it } from "bun:test";
import { freezeWindow } from "./streak-freeze.service";

describe("freeze window", () => {
  it("covers today and yesterday in UTC", () => {
    const now = new Date("2026-11-04T23:30:00.000Z");
    expect(freezeWindow(now)).toEqual(["2026-11-04", "2026-11-03"]);
  });
});
