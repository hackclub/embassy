import { createHash, timingSafeEqual } from "node:crypto";

const verifierPattern = /^[A-Za-z0-9\-._~]{43,128}$/;
const challengePattern = /^[A-Za-z0-9_-]{43}$/;

export function isPkceChallenge(value: string): boolean {
  return challengePattern.test(value);
}

export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!verifierPattern.test(verifier) || !challengePattern.test(challenge)) {
    return false;
  }
  const digest = createHash("sha256").update(verifier).digest("base64url");
  const actual = Buffer.from(digest);
  const expected = Buffer.from(challenge);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
