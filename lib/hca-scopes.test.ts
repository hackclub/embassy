import { describe, expect, it } from "bun:test";
import {
  hcaBaseScopes,
  resolveHcaBaseScopes,
  resolveHcaExtendedScopes,
  safeRedirectPath
} from "./hca-scopes";

describe("hca scopes", () => {
  it("uses the basic set without an override", () => {
    expect(resolveHcaBaseScopes(undefined)).toBe(hcaBaseScopes);
    expect(resolveHcaBaseScopes("  ")).toBe(hcaBaseScopes);
    expect(hcaBaseScopes).not.toContain("phone");
  });

  it("dedupes an override and keeps openid", () => {
    expect(resolveHcaBaseScopes("email email profile")).toBe(
      "openid email profile"
    );
  });

  it("extends the base with phone, address and birthdate once", () => {
    const extended = resolveHcaExtendedScopes(undefined).split(" ");
    expect(extended).toEqual([
      ...hcaBaseScopes.split(" "),
      "phone",
      "address",
      "birthdate"
    ]);
    const overridden = resolveHcaExtendedScopes("openid email phone").split(" ");
    expect(overridden.filter((scope) => scope === "phone")).toHaveLength(1);
    expect(overridden).toContain("birthdate");
  });
});

describe("safeRedirectPath", () => {
  it("allows same-origin relative paths", () => {
    expect(safeRedirectPath("/me/shop?category=goods")).toBe(
      "/me/shop?category=goods"
    );
  });

  it("falls back for anything else", () => {
    for (const bad of [
      undefined,
      "",
      "me",
      "//evil.test",
      "https://evil.test",
      "/\\evil.test",
      "/a\nb"
    ]) {
      expect(safeRedirectPath(bad)).toBe("/me");
    }
    expect(safeRedirectPath("x", "/me/shop")).toBe("/me/shop");
  });
});
