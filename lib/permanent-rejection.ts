import type { Prisma } from "@/generated/prisma/client";

export const permanentRejectionFallback =
  "The reviewers rejected this project permanently, so it can't be shipped again.";

// shared by the admin action and the review webhook, so both block reships the same way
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
