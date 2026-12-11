import { createHmac, timingSafeEqual } from "node:crypto";

export const demoShareCode = "demo";

const signatureLength = 22;

function shareSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

function signatureFor(userId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`wrapped-share:${userId}`)
    .digest("base64url")
    .slice(0, signatureLength);
}

export function wrappedShareCode(userId: string): string | null {
  const secret = shareSecret();
  if (!secret || !userId) return null;
  return `${Buffer.from(userId).toString("base64url")}.${signatureFor(userId, secret)}`;
}

export function userIdFromShareCode(code: string): string | null {
  const secret = shareSecret();
  if (!secret) return null;
  const [encodedUserId, signature, ...rest] = code.split(".");
  if (!encodedUserId || !signature || rest.length > 0) return null;
  const userId = Buffer.from(encodedUserId, "base64url").toString("utf8");
  if (!userId || Buffer.from(userId).toString("base64url") !== encodedUserId) return null;
  const expected = Buffer.from(signatureFor(userId, secret));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return userId;
}
