import { describe, expect, test } from "bun:test";
import {
  canBypassMaintenance,
  isMaintenanceOn,
  isOpenDuringMaintenance,
  maintenanceAllowedEmails,
} from "./maintenance";

describe("isMaintenanceOn", () => {
  test("only turns on for 1 or true", () => {
    expect(isMaintenanceOn("1")).toBe(true);
    expect(isMaintenanceOn("TRUE")).toBe(true);
    expect(isMaintenanceOn("")).toBe(false);
    expect(isMaintenanceOn("0")).toBe(false);
    expect(isMaintenanceOn(undefined)).toBe(false);
  });
});

describe("canBypassMaintenance", () => {
  const allowed = maintenanceAllowedEmails(" Admin@Example.com , ,other@example.com");

  test("parses a comma list, ignoring blanks and case", () => {
    expect(allowed).toEqual(["admin@example.com", "other@example.com"]);
  });

  test("lets listed emails through regardless of case", () => {
    expect(canBypassMaintenance("ADMIN@example.com", allowed)).toBe(true);
  });

  test("blocks everyone else, signed out people and an empty list", () => {
    expect(canBypassMaintenance("maker@example.com", allowed)).toBe(false);
    expect(canBypassMaintenance(null, allowed)).toBe(false);
    expect(canBypassMaintenance("admin@example.com", [])).toBe(false);
  });
});

describe("isOpenDuringMaintenance", () => {
  test("keeps the maintenance page, sign-in and assets open", () => {
    expect(isOpenDuringMaintenance("/migrating")).toBe(true);
    expect(isOpenDuringMaintenance("/api/auth/callback/hca")).toBe(true);
    expect(isOpenDuringMaintenance("/auth/signin")).toBe(true);
    expect(isOpenDuringMaintenance("/_next/static/chunk.js")).toBe(true);
    expect(isOpenDuringMaintenance("/logo.png")).toBe(true);
  });

  test("closes pages, apis and webhooks", () => {
    expect(isOpenDuringMaintenance("/")).toBe(false);
    expect(isOpenDuringMaintenance("/me/shop")).toBe(false);
    expect(isOpenDuringMaintenance("/api/webhooks/ari")).toBe(false);
    expect(isOpenDuringMaintenance("/api/mcp")).toBe(false);
    expect(isOpenDuringMaintenance("/api/evil.png")).toBe(false);
  });
});
