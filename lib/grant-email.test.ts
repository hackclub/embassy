import { describe, expect, test } from "bun:test";
import { parseGrantEmail } from "./grant-email";

describe("parseGrantEmail", () => {
  test("blank input clears the address", () => {
    expect(parseGrantEmail("   ")).toEqual({ ok: true, value: null });
  });

  test("trims and lowercases", () => {
    expect(parseGrantEmail("  Maker@Example.COM ")).toEqual({
      ok: true,
      value: "maker@example.com",
    });
  });

  test("rejects malformed addresses", () => {
    expect(parseGrantEmail("not-an-email").ok).toBe(false);
  });

  test("rejects addresses over 254 characters", () => {
    expect(parseGrantEmail(`${"a".repeat(250)}@example.com`).ok).toBe(false);
  });
});
