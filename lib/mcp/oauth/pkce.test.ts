import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { isPkceChallenge, verifyPkce } from "./pkce";

function challengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

describe("PKCE", () => {
  test("accepts a matching S256 verifier", () => {
    const verifier = "a".repeat(43);
    expect(verifyPkce(verifier, challengeFor(verifier))).toBe(true);
  });

  test("rejects a mismatched verifier", () => {
    const verifier = "a".repeat(43);
    expect(verifyPkce(verifier, challengeFor("b".repeat(43)))).toBe(false);
  });

  test("rejects malformed verifiers and challenges", () => {
    expect(verifyPkce("short", challengeFor("short"))).toBe(false);
    expect(verifyPkce("a".repeat(43), "not-a-challenge")).toBe(false);
    expect(isPkceChallenge("A".repeat(43))).toBe(true);
    expect(isPkceChallenge("A".repeat(42))).toBe(false);
    expect(isPkceChallenge("!".repeat(43))).toBe(false);
  });
});
