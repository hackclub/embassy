import { describe, expect, test } from "bun:test";
import { parseCursorEffectPreference } from "./cursorEffectPreference";

describe("parseCursorEffectPreference", () => {
  test("defaults to on", () => {
    expect(parseCursorEffectPreference(null)).toBe(true);
    expect(parseCursorEffectPreference("garbage")).toBe(true);
  });

  test("off disables", () => {
    expect(parseCursorEffectPreference("off")).toBe(false);
  });
});
