import { createHash } from "crypto";
import { encryptPII, decryptPII } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";

// Magic-link tokens are bearer credentials. Stored as AES-GCM ciphertext
// (so /track & /recipient URLs can be rebuilt at email time) plus a SHA-256
// hash (indexed lookup; a DB dump yields nothing usable). The hash column is
// touched only via raw SQL here, so the generated Prisma client stays unchanged.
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

// Persist ciphertext + hash for an existing order row.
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

// Reverse the URL path segment (a raw token) back to the owning order id.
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

// Recover the raw token from a row's ciphertext for URL building. Legacy rows
// that predate encryption still return their stored value unchanged.
export async function revealRecipientToken(
  stored: string | null | undefined,
): Promise<string | null> {
  if (!stored) return null;
  try {
    return await decryptPII(stored);
  } catch {
    return null;
  }
}
