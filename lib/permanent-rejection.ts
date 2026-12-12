import type { Prisma } from "@/generated/prisma/client";

export const permanentRejectionFallback =
  "The reviewers rejected this project permanently, so it can't be shipped again.";

export function markProjectPermanentlyRejected(
  db: Pick<Prisma.TransactionClient, "project">,
  projectId: string,
  reason: string,
  rejectedAt: Date = new Date(),
) {
  return db.project.update({
    where: { id: projectId },
    data: {
      permanentlyRejectedAt: rejectedAt,
      permanentlyRejectedReason: reason,
    },
  });
}
