import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { authProviders } from "../auth";
import {
  bindStateToUser,
  newOAuthState,
  readBoundState,
} from "../lib/hackatime";
import { USER_PII_FIELDS } from "../lib/encryption";

const AUTH_SOURCE = readFileSync(join(import.meta.dir, "..", "auth.ts"), "utf8");

describe("the sign-in refresh encrypts identity before writing", () => {
  const signInBlock = AUTH_SOURCE.slice(
    AUTH_SOURCE.indexOf("async signIn({ user, account, profile })"),
    AUTH_SOURCE.indexOf("async signOut("),
  );

  test("the sign-in event handler exists", () => {
    expect(signInBlock.length).toBeGreaterThan(0);
  });

  test("its user update encrypts the record, not the raw record", () => {
    const update = signInBlock.slice(
      signInBlock.indexOf("prisma.user.update({"),
      signInBlock.indexOf("} catch (e)"),
    );
    expect(update).toContain("encryptPIIFields(data, USER_PII_FIELDS)");
    expect(update).not.toMatch(/data:\s*data\s*,?\s*\n/);
  });

  test("every identity field the handler collects is in the encryption list", () => {
    const collected = [...signInBlock.matchAll(/take\("(address[A-Za-z]*|firstName|lastName)"/g)]
      .flatMap((m) => (typeof m[1] === "string" ? [m[1]] : []));
    expect(collected.length).toBeGreaterThan(0);
    for (const field of collected) {
      expect(USER_PII_FIELDS as readonly string[]).toContain(field);
    }
  });

  test("USER_PII_FIELDS covers the address columns the reader decrypts", () => {
    expect(USER_PII_FIELDS).toContain("addressLine1");
    expect(USER_PII_FIELDS).toContain("addressCity");
    expect(USER_PII_FIELDS).toContain("addressPostal");
    expect(USER_PII_FIELDS).toContain("addressCountry");
  });
});

describe("auth provider invariant", () => {
  test("hackclub is the only configured provider", () => {
    expect(authProviders.length).toBe(1);
    expect(authProviders[0]?.id).toBe("hackclub");
  });

  test("no provider but hackclub enables dangerous email account linking", () => {
    for (const provider of authProviders) {
      const linking = (provider as { allowDangerousEmailAccountLinking?: boolean })
        .allowDangerousEmailAccountLinking;
      expect(linking === true ? provider.id : true).toBe("hackclub");
    }
  });
});

describe("OAuth state is bound to the initiating user", () => {
  test("round-trips the user id and the random state", () => {
    const state = newOAuthState();
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    expect(readBoundState(bindStateToUser("cku1abc2def3", state))).toEqual({
      userId: "cku1abc2def3",
      state,
    });
  });

  test("each state is unpredictable", () => {
    const states = new Set(Array.from({ length: 32 }, () => newOAuthState()));
    expect(states.size).toBe(32);
  });

  test("a cookie minted for another maker still parses, but does not match", () => {
    const state = newOAuthState();
    const stale = readBoundState(bindStateToUser("user-a", state));
    expect(stale?.userId).toBe("user-a");
    expect(stale?.userId === "user-b").toBe(false);
  });

  test("rejects cookies that are not <userId>.<64 hex>", () => {
    expect(readBoundState(undefined)).toBeNull();
    expect(readBoundState("")).toBeNull();
    expect(readBoundState("user-a.nothex")).toBeNull();
    expect(readBoundState(".abc")).toBeNull();
    expect(readBoundState(`user.a.${newOAuthState()}`)).toBeNull();
  });
});
