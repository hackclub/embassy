import { describe, expect, it } from "bun:test";

import { preferredName } from "./user-name";

describe("preferredName", () => {
  it("prefers the self-chosen name over the legal one", () => {
    expect(
      preferredName({ displayName: "Zara", name: "Zainab Al-Hussein", email: "z@example.com" }),
    ).toBe("Zara");
  });

  it("falls back to the legal name, then the email, then the placeholder", () => {
    expect(preferredName({ name: "Zainab", email: "z@example.com" })).toBe("Zainab");
    expect(preferredName({ email: "z@example.com" })).toBe("z@example.com");
    expect(preferredName({}, "Admin")).toBe("Admin");
  });

  // An empty string is a real hazard here: the admin list renders these straight
  // into a cell, and `||` would silently skip past a blank preferred name to the
  // legal one, which is the opposite of what the maker asked for.
  it("does not treat an empty preferred name as absent", () => {
    expect(preferredName({ displayName: "", name: "Zainab" })).toBe("");
  });

  it("survives a nullish user", () => {
    expect(preferredName(null)).toBe("Unknown");
    expect(preferredName(undefined, "Admin")).toBe("Admin");
  });
});