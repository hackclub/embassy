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

/**
 * The sign-in event handler rebuilds the maker's identity from the OIDC profile
 * and writes it back on every sign in. That write has to encrypt, or the row
 * silently holds plaintext and every reader logs `pii_legacy_plaintext_read`.
 * It held plaintext once already: the handler collected claims into a record
 * and passed it straight to `prisma.user.update`, while `createUser` and
 * `updateUser` encrypted fine. Nothing about the reader can catch that, because
 * a plaintext row reads as "not an encrypted envelope" whether or not the
 * writer meant it to be encrypted.
 */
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
    // The write must not hand the raw claim record to the database.
    expect(update).not.toMatch(/data:\s*data\s*,?\s*\n/);
  });

  test("every identity field the handler collects is in the encryption list", () => {
    // `take()` collects OIDC claims into `data`; anything it can put there that
    // is also PII must appear in USER_PII_FIELDS or it is written as plaintext.
    const collected = [...signInBlock.matchAll(/take\("(address[A-Za-z]*|firstName|lastName)"/g)]
      .flatMap((m) => (typeof m[1] === "string" ? [m[1]] : []));
    expect(collected.length).toBeGreaterThan(0);
    for (const field of collected) {
      expect(USER_PII_FIELDS as readonly string[]).toContain(field);
    }
  });

  test("USER_PII_FIELDS covers the address columns the reader decrypts", () => {
    // The reader list is the ground truth: whatever it tries to decrypt must
    // be in the writer's encryption list, or a row written by one path is
    // unreadable by the other.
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
