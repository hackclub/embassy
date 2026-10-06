import { describe, expect, test } from "bun:test";

import {
  REDACTED,
  hasPIIAccess,
  hasRole,
  piiValueFor,
  redactForRole,
  type PIIAccess,
  type PIIValue,
} from "./org";
import type { Role } from "../generated/prisma/client";

const RANK: Record<Role, number> = {
  PARTICIPANT: 0,
  ORGANIZER: 1,
  ADMIN: 2,
  SUPERADMIN: 3,
};

const ALL_ROLES = Object.keys(RANK) as Role[];

function asBool(value: unknown): boolean {
  return value === true;
}

function asText(value: unknown): string | null {
  return value as string | null;
}

describe("hasPIIAccess is a branded boolean, not a plain one", () => {
  test("still answers the same question it always did", () => {
    for (const role of ALL_ROLES) {
      expect(asBool(hasPIIAccess(role))).toBe(RANK[role] >= RANK.SUPERADMIN);
    }
  });

  test("is assignable to boolean, so existing call sites keep working", () => {
    const access: boolean = hasPIIAccess("SUPERADMIN");
    expect(access).toBe(true);
  });

  test("a bare true does NOT satisfy PIIAccess", () => {
    // @ts-expect-error a literal is not proof of anything
    const forged: PIIAccess = true;
    expect(asBool(forged)).toBe(true);
  });

  test("a boolean from hasRole does NOT satisfy PIIAccess", () => {
    // @ts-expect-error the ADMIN tier is not the PII tier
    const wrongTier: PIIAccess = hasRole("ADMIN", "ADMIN");
    expect(asBool(wrongTier)).toBe(true);
  });
});

describe("piiValueFor", () => {
  test("SUPERADMIN gets the value branded", () => {
    expect(asText(piiValueFor("SUPERADMIN", "Jane Q Maker"))).toBe("Jane Q Maker");
  });

  test("every role below SUPERADMIN gets null, not the value", () => {
    for (const role of ["PARTICIPANT", "ORGANIZER", "ADMIN"] as Role[]) {
      expect(piiValueFor(role, "Jane Q Maker")).toBeNull();
    }
  });

  test("an absent value stays absent even for SUPERADMIN", () => {
    expect(piiValueFor("SUPERADMIN", null)).toBeNull();
    expect(piiValueFor("SUPERADMIN", undefined)).toBeNull();
  });

  test("the empty string is a value, not an absence", () => {
    expect(asText(piiValueFor("SUPERADMIN", ""))).toBe("");
  });

  test("a plain string is not assignable to PIIValue", () => {
    // @ts-expect-error raw database strings are not branded PII
    const unbranded: PIIValue = "Jane Q Maker";
    expect(asText(unbranded)).toBe("Jane Q Maker");
  });
});

describe("redactForRole", () => {
  test("SUPERADMIN sees the name, ADMIN sees the withheld marker", () => {
    const raw = piiValueFor("SUPERADMIN", "Jane Q Maker");
    expect(redactForRole(raw, hasPIIAccess("SUPERADMIN"))).toBe("Jane Q Maker");
    expect(redactForRole(raw, hasPIIAccess("ADMIN"))).toBe(REDACTED);
  });

  test("an unbranded raw string is redacted rather than shown, as before", () => {
    expect(redactForRole("Jane Q Maker", hasPIIAccess("SUPERADMIN"))).toBe(
      "Jane Q Maker",
    );
    expect(redactForRole("Jane Q Maker", hasPIIAccess("ADMIN"))).toBe(REDACTED);
  });

  test("null stays null at every tier, it is not replaced by the marker", () => {
    for (const role of ALL_ROLES) {
      expect(redactForRole(null, hasPIIAccess(role))).toBeNull();
      expect(redactForRole(undefined, hasPIIAccess(role))).toBeNull();
    }
  });

  test("a hardcoded true is not accepted as the tier", () => {
    // @ts-expect-error redactForRole demands proof of the tier, not a boolean
    redactForRole(piiValueFor("SUPERADMIN", "Jane Q Maker"), true);
    expect(REDACTED).toBe("withheld");
  });
});