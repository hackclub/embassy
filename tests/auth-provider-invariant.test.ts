import { describe, expect, test } from "bun:test";
import { authProviders } from "../auth";
import {
  bindStateToUser,
  newOAuthState,
  readBoundState,
} from "../lib/hackatime";

// CI guard for the `allowDangerousEmailAccountLinking` invariant.
//
// That flag makes Auth.js attach a provider identity to an existing `User` row
// purely on a matching email. With one provider that is safe (the row was
// created by that same verified provider). The moment a second provider is
// added, every sign-in becomes an account-takeover oracle for any email the new
// provider asserts, so this test has to fail on the same commit that adds one —
// forcing the author through the steps in the comment above the flag.

describe("auth provider invariant", () => {
  test("hackclub is the only configured provider", () => {
    expect(authProviders.length).toBe(1);
    expect(authProviders[0]?.id).toBe("hackclub");
  });

  test("no provider but hackclub enables dangerous email account linking", () => {
    for (const provider of authProviders) {
      const linking = (provider as { allowDangerousEmailAccountLinking?: boolean })
        .allowDangerousEmailAccountLinking;
      // Left on only for the single hackclub provider; a second provider must
      // have it deleted (and an explicit, audited link flow in its place).
      expect(linking === true ? provider.id : true).toBe("hackclub");
    }
  });
});

describe("OAuth state is bound to the initiating user", () => {
  test("round-trips the user id and the random state", () => {
    const state = newOAuthState();
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    const bound = readBoundState(bindStateToUser("cku1abc2def3", state));
    expect(bound).toEqual({ userId: "cku1abc2def3", state });
  });

  test("each state is unpredictable", () => {
    const states = new Set(Array.from({ length: 32 }, () => newOAuthState()));
    expect(states.size).toBe(32);
  });

  test("a cookie minted for another maker still parses, but does not match", () => {
    // The point of the binding: the stale cookie is well-formed, so the
    // callback must compare the embedded id, not just the state.
    const state = newOAuthState();
    const stale = readBoundState(bindStateToUser("user-a", state));
    expect(stale?.userId).toBe("user-a");
    expect(stale?.userId === "user-b").toBe(false);
  });

  test("rejects cookies that are not <userId>.<64 hex>", () => {
    expect(readBoundState(undefined)).toBeNull();
    expect(readBoundState("")).toBeNull();
    expect(readBoundState(newOAuthState())).toBeNull();
    expect(readBoundState("user-a.nothex")).toBeNull();
    expect(readBoundState(".abc")).toBeNull();
    expect(readBoundState(`user.a.${newOAuthState()}`)).toBeNull();
  });
});
