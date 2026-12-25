import { describe, expect, it } from "bun:test";
import { minutesToGo, timeLeftText } from "./boardText";

describe("board text", () => {
  it("counts the minutes still needed today", () => {
    expect(minutesToGo(37 * 60, "mo")).toBe(23);
    expect(minutesToGo(0, "mo")).toBe(60);
  });

  it("needs nothing once today is coded or frozen", () => {
    expect(minutesToGo(3600, "mo")).toBeNull();
    expect(minutesToGo(0, "mc")).toBeNull();
    expect(minutesToGo(0, "mf")).toBeNull();
  });

  it("shows hours and minutes left", () => {
    expect(timeLeftText(5 * 3600 + 7 * 60)).toBe("5h 7m");
    expect(timeLeftText(3600)).toBe("1h 0m");
    expect(timeLeftText(59)).toBe("1m");
    expect(timeLeftText(0)).toBe("0m");
  });
});
