import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { slackConsentToken, verifySlackConsentToken } from "./slack-consent-token";

describe("slack consent token", () => {
  let previousSecret: string | undefined;

  beforeEach(() => {
    previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "test-secret";
  });

  afterEach(() => {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
  });

  test("accepts the token it produced", () => {
    const token = slackConsentToken("user_1");
    expect(token.length).toBeGreaterThan(20);
    expect(verifySlackConsentToken("user_1", token)).toBe(true);
  });

  test("rejects a token for a different user", () => {
    expect(verifySlackConsentToken("user_2", slackConsentToken("user_1"))).toBe(false);
  });

  test("rejects a tampered token", () => {
    const token = slackConsentToken("user_1");
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verifySlackConsentToken("user_1", tampered)).toBe(false);
  });

  test("rejects everything when the secret is missing", () => {
    delete process.env.AUTH_SECRET;
    expect(slackConsentToken("user_1")).toBe("");
    expect(verifySlackConsentToken("user_1", "")).toBe(false);
  });
});
