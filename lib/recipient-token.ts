import { createHash } from "crypto";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export type RecipientTokenRecord = { raw: string; hash: string; enc: string };

/**
 * Lifetime of a recipient magic link.
 *
 * Long enough to cover a real overseas passport application (the form asks for
 * a photo, a date of birth and an emergency contact), short enough that a
 * forwarded or leaked URL is not a durable credential. The link is the only
 * thing authorising /recipient/[token], which renders decrypted PII, so this
 * bound is the whole access-control story for that surface.
 */
export const RECIPIENT_TOKEN_TTL_DAYS = 90;

export function hashRecipientToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function newRecipientToken(): Promise<RecipientTokenRecord> {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { raw, hash: hashRecipientToken(raw), enc: await encryptPII(raw) };
}

export async function storeRecipientToken(
  orderId: string,
  rec: RecipientTokenRecord,
): Promise<void> {
  const expiresAt = new Date(Date.now() + RECIPIENT_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.$executeRawUnsafe(
    `UPDATE "PassportOrder" SET "recipientToken" = $1, "recipientTokenHash" = $2, "recipientTokenExpiresAt" = $3 WHERE "id" = $4`,
    rec.enc,
    rec.hash,
    expiresAt,
    orderId,
  );
}

/**
 * Resolve a raw token to its order, honouring expiry.
 *
 * Rows written before the expiry column existed have NULL and are still
 * accepted: backdating a live order into an unusable state would be worse than
 * the gap it closes, and those tokens are independently bounded by the order
 * leaving AWAITING_RECIPIENT_DETAILS plus the retention sweep.
 */
export async function findOrderIdByRecipientToken(
  rawToken: string,
): Promise<string | null> {
  if (!rawToken || rawToken.length > 256) return null;
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT "id" FROM "PassportOrder"
      WHERE "recipientTokenHash" = $1
        AND ("recipientTokenExpiresAt" IS NULL OR "recipientTokenExpiresAt" > now())
      LIMIT 1`,
    hashRecipientToken(rawToken),
  );
  return rows[0]?.id ?? null;
}

export async function revealRecipientToken(
  stored: string | null | undefined,
): Promise<string | null> {
  if (!stored) return null;
  try {
    return await decryptPII(stored);
  } catch (err) {
    // Callers treat null as "nothing to do" and return quietly, so a rotated or
    // wrong PII_ENCRYPTION_KEY used to stop every transactional email with zero
    // signal — and left recipient tracking pages stale after a shipment was
    // added. Make the failure loud.
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "recipient_token_decrypt_failed",
    );
    return null;
  }
}
