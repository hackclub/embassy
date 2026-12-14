import type { Prisma } from "@/generated/prisma/client";

// hackatime names stay claimed once shipped: the claim is the double-dip guard
export async function closeMembershipLeftovers(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
) {
  await tx.project.update({
    where: { id: projectId },
    data: { inviteCode: null, inviteCodeRotatedAt: null },
  });
  const everSubmitted = await tx.submission.findFirst({
    where: { projectId },
    select: { id: true },
  });
  if (everSubmitted) return;
  await tx.projectHackatimeClaim.deleteMany({ where: { projectId, userId } });
}
