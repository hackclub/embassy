import { prisma } from "@/lib/prisma";
import { ApiError } from "./errors";
import { pruneOccasionally } from "./prune";

export const nonceWindowSeconds = 600;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export async function claimNonce(
  keyId: string,
  nonce: string,
  now = new Date(),
): Promise<void> {
  const cutoff = new Date(now.getTime() - nonceWindowSeconds * 1000);
  await prisma.thesisAdminNonce.deleteMany({
    where: { keyId, nonce, createdAt: { lt: cutoff } },
  });
  try {
    await prisma.thesisAdminNonce.create({
      data: { keyId, nonce, createdAt: now },
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new ApiError("replayed", "This request was already received.");
    throw error;
  }
  pruneOccasionally("nonce", () =>
    prisma.thesisAdminNonce.deleteMany({
      where: { createdAt: { lt: cutoff } },
    }),
  );
}
