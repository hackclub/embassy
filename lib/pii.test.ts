import { describe, expect, test } from "bun:test";
import { maskEmail } from "./pii";

describe("maskEmail", () => {
  test("keeps one character of the local part and the whole domain", () => {
    expect(maskEmail("jane.doe@example.com")).toBe("j***@example.com");
    expect(maskEmail("a@example.com")).toBe("a***@example.com");
  });

  test("handles subdomains and plus addressing", () => {
    expect(maskEmail("jane+passports@mail.example.co.uk")).toBe(
      "j***@mail.example.co.uk"
    );
  });

  test("never leaks a multi-character local part", () => {
    // Guards the /track regression specifically: the local part must collapse to
    // one character whatever its length.
    for (const local of ["a", "ab", "jane.doe", "averylonglocalpart"]) {
      const masked = maskEmail(`${local}@example.com`) ?? "";
      expect(masked).toBe(`${local[0]}***@example.com`);
    }
  });

  test("uses the last @ so a quoted local part cannot smuggle a domain", () => {
    expect(maskEmail('weird@local@example.com')).toBe("w***@example.com");
  });

  test("refuses to echo something that is not an address", () => {
    expect(maskEmail("not-an-email")).toBeNull();
    expect(maskEmail("@example.com")).toBeNull();
  });

  test("passes through nothing", () => {
    expect(maskEmail(null)).toBeNull();
    expect(maskEmail(undefined)).toBeNull();
    expect(maskEmail("")).toBeNull();
  });
});