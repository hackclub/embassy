import { createHash } from "crypto";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import logger from "@/lib/logger";

export type RecipientTokenRecord = { raw: string; hash: string; enc: string };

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
    logger.error(
      { err: err instanceof Error ? err.message : String(err) },
      "recipient_token_decrypt_failed",
    );
    return null;
  }
}
