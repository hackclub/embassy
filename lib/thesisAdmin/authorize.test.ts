import { describe, expect, test } from "bun:test";
import { assertAuthorized, type AuthorizationTarget } from "./authorize";
import { ApiError } from "./errors";
import type { AdminClaims, AdminRole } from "./types";

const claims = (role: AdminRole, pii = false): AdminClaims => ({
  keyId: "k1",
  actor: "someone@example.com",
  actorSlackId: "",
  role,
  pii,
});

const target = (
  overrides: Partial<AuthorizationTarget> = {},
): AuthorizationTarget => ({
  method: "GET",
  minRole: "admin",
  superadminOnly: false,
  systemOk: true,
  ...overrides,
});

function denied(run: () => void): boolean {
  try {
    run();
    return false;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("forbidden");
    return true;
  }
}

describe("assertAuthorized", () => {
  test("admin and superadmin reach admin routes", () => {
    expect(denied(() => assertAuthorized(claims("admin"), target()))).toBe(
      false,
    );
    expect(denied(() => assertAuthorized(claims("superadmin"), target()))).toBe(
      false,
    );
  });

  test("superadmin-only actions block admin", () => {
    expect(
      denied(() =>
        assertAuthorized(claims("admin"), target({ superadminOnly: true })),
      ),
    ).toBe(true);
    expect(
      denied(() =>
        assertAuthorized(claims("admin"), target({ minRole: "superadmin" })),
      ),
    ).toBe(true);
    expect(
      denied(() =>
        assertAuthorized(
          claims("superadmin"),
          target({ superadminOnly: true }),
        ),
      ),
    ).toBe(false);
  });

  test("reviewer only reaches reviewer-level routes", () => {
    expect(denied(() => assertAuthorized(claims("reviewer"), target()))).toBe(
      true,
    );
    expect(
      denied(() =>
        assertAuthorized(claims("reviewer"), target({ method: "POST" })),
      ),
    ).toBe(true);
    expect(
      denied(() =>
        assertAuthorized(claims("reviewer"), target({ minRole: "reviewer" })),
      ),
    ).toBe(false);
  });

  test("system reads but never writes", () => {
    expect(denied(() => assertAuthorized(claims("system"), target()))).toBe(
      false,
    );
    expect(
      denied(() =>
        assertAuthorized(claims("system"), target({ systemOk: false })),
      ),
    ).toBe(true);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      expect(
        denied(() => assertAuthorized(claims("system"), target({ method }))),
      ).toBe(true);
    }
  });

  test("system never reaches superadmin-only reads", () => {
    expect(
      denied(() =>
        assertAuthorized(claims("system"), target({ superadminOnly: true })),
      ),
    ).toBe(true);
    expect(
      denied(() =>
        assertAuthorized(claims("system"), target({ minRole: "superadmin" })),
      ),
    ).toBe(true);
  });

  test("pii needs a superadmin", () => {
    expect(
      denied(() => assertAuthorized(claims("admin", true), target())),
    ).toBe(true);
    expect(
      denied(() =>
        assertAuthorized(
          claims("reviewer", true),
          target({ minRole: "reviewer" }),
        ),
      ),
    ).toBe(true);
    expect(
      denied(() => assertAuthorized(claims("superadmin", true), target())),
    ).toBe(false);
  });
});
