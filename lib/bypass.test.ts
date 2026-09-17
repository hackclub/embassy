import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { BYPASS_USER_ID, isAuthBypassEnabled, isBypassUser } from "./bypass";

const originalEnv = { ...process.env };
afterEach(() => {
  for (const key of ["NODE_ENV", "ADMIN_BYPASS"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe("authentication bypass", () => {
  it("fails closed in production for every accepted flag", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    for (const flag of ["true", "1", "yes", " TRUE ", " YES "]) {
      process.env.ADMIN_BYPASS = flag;
      expect(isAuthBypassEnabled()).toBe(false);
      expect(isBypassUser(BYPASS_USER_ID)).toBe(false);
    }
  });

  it("still permits explicit local development bypass", () => {
    const warning = spyOn(console, "warn").mockImplementation(() => {});
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "development";
      process.env.ADMIN_BYPASS = " YES ";
      expect(isAuthBypassEnabled()).toBe(true);
      expect(isBypassUser(BYPASS_USER_ID)).toBe(true);
      expect(isBypassUser("other-user")).toBe(false);
      process.env.ADMIN_BYPASS = "false";
      expect(isAuthBypassEnabled()).toBe(false);
    } finally {
      warning.mockRestore();
    }
  });
});
