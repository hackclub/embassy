import { describe, expect, test } from "bun:test";
import { formText, isInvalidTextEncodingError, stripNul } from "./strip-nul";

describe("stripNul", () => {
  test("removes every nul and keeps the rest", () => {
    expect(stripNul("a\u0000b\u0000\u0000c")).toBe("abc");
  });
  test("returns undefined for missing values", () => {
    expect(stripNul(null)).toBeUndefined();
    expect(stripNul(undefined)).toBeUndefined();
  });
  test("formText ignores files and cleans strings", () => {
    expect(formText("x\u0000y")).toBe("xy");
    expect(formText(null)).toBeUndefined();
    expect(formText(new File([], "a.txt"))).toBeUndefined();
  });
});

describe("isInvalidTextEncodingError", () => {
  test("finds 22021 nested in a driver adapter error", () => {
    const error = { code: "P2039", meta: { driverAdapterError: { cause: { originalCode: "22021" } } } };
    expect(isInvalidTextEncodingError(error)).toBe(true);
  });
  test("ignores other errors", () => {
    expect(isInvalidTextEncodingError({ code: "P2002" })).toBe(false);
    expect(isInvalidTextEncodingError(new Error("boom"))).toBe(false);
    expect(isInvalidTextEncodingError(null)).toBe(false);
  });
});
