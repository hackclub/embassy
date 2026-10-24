import { createHmac, timingSafeEqual } from "node:crypto";

function consentSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

export function slackConsentToken(userId: string): string {
  const secret = consentSecret();
  if (!secret || !userId) return "";
  return createHmac("sha256", secret).update(`slack-updates:${userId}`).digest("base64url");
}

export function verifySlackConsentToken(userId: string, token: string): boolean {
  const expected = slackConsentToken(userId);
  if (!expected || !token) return false;
  const expectedBytes = Buffer.from(expected);
  const providedBytes = Buffer.from(token);
  return (
    expectedBytes.length === providedBytes.length &&
    timingSafeEqual(expectedBytes, providedBytes)
  );
}
