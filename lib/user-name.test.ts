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

  it("does not treat an empty preferred name as absent", () => {
    expect(preferredName({ displayName: "", name: "Zainab" })).toBe("");
  });

  it("survives a nullish user", () => {
    expect(preferredName(null)).toBe("Unknown");
    expect(preferredName(undefined, "Admin")).toBe("Admin");
  });
});