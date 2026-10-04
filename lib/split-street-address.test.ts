import { describe, expect, it } from "bun:test";
import { splitStreetAddress } from "./split-street-address";

describe("splitStreetAddress", () => {
  // The whole reason this exists: a single-line Unified field must never receive
  // an embedded newline. Every case below asserts on the absence of \n rather
  // than only on the split, so a regression cannot pass by accident.
  const noNewline = (parts: { line1: string | null; line2: string | null }) => {
    expect(parts.line1 ?? "").not.toContain("\n");
    expect(parts.line2 ?? "").not.toContain("\n");
  };

  it("splits a two-line US address", () => {
    const r = splitStreetAddress("123 Example St\nApt 4B");
    expect(r).toEqual({ line1: "123 Example St", line2: "Apt 4B" });
    noNewline(r);
  });

  it("collapses three or more lines into one Line 2", () => {
    const r = splitStreetAddress("12 High St\nFlat 2\nBuilding C");
    expect(r).toEqual({ line1: "12 High St", line2: "Flat 2, Building C" });
    noNewline(r);
  });

  it("normalises CRLF rather than leaving a stray carriage return", () => {
    // Splitting on \n alone would leave "123 Example St\r" as Line 1 -- the same
    // defect one character narrower, and invisible in most diffs.
    const r = splitStreetAddress("123 Example St\r\nApt 4B");
    expect(r.line1).toBe("123 Example St");
    expect(r.line1).not.toContain("\r");
    expect(r.line2).toBe("Apt 4B");
  });

  it("handles a lone CR", () => {
    const r = splitStreetAddress("123 Example St\rApt 4B");
    expect(r.line1).toBe("123 Example St");
    expect(r.line2).toBe("Apt 4B");
  });

  it("trims surrounding whitespace on each line", () => {
    const r = splitStreetAddress("  123 Example St  \n  Apt 4B  ");
    expect(r).toEqual({ line1: "123 Example St", line2: "Apt 4B" });
  });

  it("drops blank interior lines instead of emitting empty separators", () => {
    const r = splitStreetAddress("123 Example St\n\n\nApt 4B");
    expect(r).toEqual({ line1: "123 Example St", line2: "Apt 4B" });
  });

  it("leaves a single-line address alone", () => {
    expect(splitStreetAddress("123 Example St")).toEqual({
      line1: "123 Example St",
      line2: null,
    });
  });

  it("preserves a non-ASCII address intact", () => {
    const r = splitStreetAddress("12 Rue de la Paix\nBâtiment 4");
    expect(r).toEqual({ line1: "12 Rue de la Paix", line2: "Bâtiment 4" });
    noNewline(r);
  });

  // The precedence rule, which is the easy thing to get wrong: concatenating
  // would produce "12 High St, Flat 2, Flat 2".
  it("prefers the split remainder over an explicit Line 2", () => {
    expect(splitStreetAddress("12 High St\nFlat 2", "Flat 2")).toEqual({
      line1: "12 High St",
      line2: "Flat 2",
    });
  });

  it("falls back to the explicit Line 2 when there is no remainder", () => {
    expect(splitStreetAddress("12 High St", "Flat 2")).toEqual({
      line1: "12 High St",
      line2: "Flat 2",
    });
  });

  it("falls back to the explicit Line 2 when the street address is blank", () => {
    expect(splitStreetAddress("   ", "Flat 2")).toEqual({
      line1: null,
      line2: "Flat 2",
    });
  });

  it("returns nulls for empty input rather than empty strings", () => {
    // An empty string would pass a `!isBlank()` check in a way null does not, and
    // Unified's field map drops nulls but keeps "".
    for (const input of ["", "   ", "\n", "\n\n", null, undefined]) {
      expect(splitStreetAddress(input)).toEqual({ line1: null, line2: null });
    }
  });

  // Leading blank lines are noise, not structure: the first non-empty line is
  // Line 1. I initially asserted null here and the test was wrong, not the code.
  it("treats leading blank lines as noise rather than structure", () => {
    expect(splitStreetAddress("\n\nApt 4B")).toEqual({
      line1: "Apt 4B",
      line2: null,
    });
  });

  it("trims an explicit Line 2", () => {
    expect(splitStreetAddress("12 High St", "  Flat 2  ").line2).toBe("Flat 2");
  });

  // Property, not example: no input shape should ever produce a newline in
  // either half, which is the invariant the push depends on.
  it("never emits a newline for any input", () => {
    const inputs = [
      "a\nb",
      "a\r\nb",
      "a\rb",
      "\n\n\n",
      "a\n\nb\n\nc",
      "  \n  a  \n  b  \n  ",
      "single",
      "unicode ✓\nsecond ✓",
    ];
    for (const input of inputs) {
      noNewline(splitStreetAddress(input, "explicit\nline2"));
      noNewline(splitStreetAddress(input));
    }
  });
});
