import { describe, expect, it } from "bun:test";
import {
  hcaAddressPortalUrl,
  hcaBaseScopes,
  markHcaFetched,
  resolveHcaBaseScopes,
  resolveHcaExtendedScopes,
  safeRedirectPath,
  wasHcaFetched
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

describe("markHcaFetched", () => {
  it("adds the marker and keeps existing params and hash", () => {
    expect(markHcaFetched("/me/shop")).toBe("/me/shop?hca=fetched");
    expect(markHcaFetched("/me/shop?category=goods")).toBe(
      "/me/shop?category=goods&hca=fetched"
    );
    expect(markHcaFetched("/me/shop?category=goods#top")).toBe(
      "/me/shop?category=goods&hca=fetched#top"
    );
  });

  it("does not stack markers on a repeat fetch", () => {
    expect(markHcaFetched(markHcaFetched("/me/shop"))).toBe("/me/shop?hca=fetched");
  });

  it("never turns a checked path into a protocol-relative url", () => {
    expect(markHcaFetched("/.//evil.test")).toBe("/.//evil.test?hca=fetched");
  });

  it("is read back only for the exact value", () => {
    expect(wasHcaFetched("fetched")).toBe(true);
    expect(wasHcaFetched(undefined)).toBe(false);
    expect(wasHcaFetched("1")).toBe(false);
  });
});

describe("hcaAddressPortalUrl", () => {
  it("points at the hca address portal with an encoded return url", () => {
    const portal = new URL(
      hcaAddressPortalUrl("https://embassy.example/me/shop?category=goods")
    );
    expect(portal.origin).toBe("https://auth.hackclub.com");
    expect(portal.pathname).toBe("/portal/address");
    expect(portal.searchParams.get("return_to")).toBe(
      "https://embassy.example/me/shop?category=goods"
    );
  });
});
