import { describe, expect, it } from "bun:test";

import { splitPreferredName } from "./split-preferred-name";

describe("splitPreferredName", () => {
  it("uses the preferred name when it splits into two parts", () => {
    expect(
      splitPreferredName("Kyoumi Matsumoto", "Zainab Al-Hussein", "Al-Hussein"),
    ).toEqual({ firstName: "Kyoumi", lastName: "Matsumoto" });
  });

  // This is the case that makes the fallback necessary. "Kyoumi" alone would leave
  // Last Name empty, and the YSWS push rejects a missing required field, so half a
  // name is worse than the legal one.
  it("falls back to the legal name when the preferred name is one word", () => {
    expect(splitPreferredName("Kyoumi", "Zainab", "Al-Hussein")).toEqual({
      firstName: "Zainab",
      lastName: "Al-Hussein",
    });
  });

  it("falls back when there is no preferred name at all", () => {
    expect(splitPreferredName(null, "Zainab", "Al-Hussein")).toEqual({
      firstName: "Zainab",
      lastName: "Al-Hussein",
    });
    expect(splitPreferredName("   ", "Zainab", "Al-Hussein")).toEqual({
      firstName: "Zainab",
      lastName: "Al-Hussein",
    });
  });

  it("keeps everything after the first word in the last name", () => {
    expect(splitPreferredName("Ana Maria de la Cruz", "X", "Y")).toEqual({
      firstName: "Ana",
      lastName: "Maria de la Cruz",
    });
  });

  // Never returns a half filled pair, because that is what the push rejects.
  it("never returns one name with an empty other", () => {
    for (const preferred of [null, "", "Solo", "  ", "A B"]) {
      const got = splitPreferredName(preferred, "Zainab", "Al-Hussein");
      expect(got).not.toBeNull();
      expect(got!.firstName.trim().length).toBeGreaterThan(0);
      expect(got!.lastName.trim().length).toBeGreaterThan(0);
    }
  });

  it("returns null when there is nothing usable anywhere", () => {
    expect(splitPreferredName(null, null, null)).toBeNull();
    expect(splitPreferredName("Solo", null, null)).toBeNull();
    expect(splitPreferredName("Solo", "Zainab", "   ")).toBeNull();
  });
});