import { createHash } from "crypto";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export type RecipientTokenRecord = { raw: string; hash: string; enc: string };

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
  await prisma.$executeRawUnsafe(
    `UPDATE "PassportOrder" SET "recipientToken" = $1, "recipientTokenHash" = $2 WHERE "id" = $3`,
    rec.enc,
    rec.hash,
    orderId,
  );
}

export async function findOrderIdByRecipientToken(
  rawToken: string,
): Promise<string | null> {
  if (!rawToken || rawToken.length > 256) return null;
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT "id" FROM "PassportOrder" WHERE "recipientTokenHash" = $1 LIMIT 1`,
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
