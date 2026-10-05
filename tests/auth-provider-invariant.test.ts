import { describe, expect, test } from "bun:test";
import { authProviders } from "../auth";
import {
  bindStateToUser,
  newOAuthState,
  readBoundState,
} from "../lib/hackatime";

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
    const bound = readBoundState(bindStateToUser("cku1abc2def3", state));
    expect(bound).toEqual({ userId: "cku1abc2def3", state });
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
    expect(readBoundState(newOAuthState())).toBeNull();
    expect(readBoundState("user-a.nothex")).toBeNull();
    expect(readBoundState(".abc")).toBeNull();
    expect(readBoundState(`user.a.${newOAuthState()}`)).toBeNull();
  });
});
