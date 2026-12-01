import { describe, expect, test } from "bun:test";
import { accessTokenTtlSeconds, narrowScopes } from "./tokens";

const storedScopes = ["admin:read", "admin:write"] as const;

describe("OAuth token scopes", () => {
  test("keeps stored scopes when none are requested", () => {
    expect(narrowScopes([...storedScopes], null)).toEqual([
      "admin:read",
      "admin:write",
    ]);
  });

  test("narrows to a requested scope", () => {
    expect(narrowScopes([...storedScopes], "admin:read")).toEqual([
      "admin:read",
    ]);
  });

  test("adds read when write is requested", () => {
    expect(narrowScopes([...storedScopes], "admin:write")).toEqual([
      "admin:read",
      "admin:write",
    ]);
  });

  test("rejects empty scope requests", () => {
    expect(() => narrowScopes([...storedScopes], "")).toThrow(
      "The requested scope is not available.",
    );
  });

  test("rejects unknown or unheld scopes", () => {
    expect(() => narrowScopes([...storedScopes], "admin:unknown")).toThrow(
      "The requested scope is not available.",
    );
    expect(() => narrowScopes(["admin:read"], "admin:write")).toThrow(
      "The requested scope is not available.",
    );
  });

  test("uses a one-hour access token lifetime", () => {
    expect(accessTokenTtlSeconds).toBe(3600);
  });
});
