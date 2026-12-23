import type { Prisma } from "@/generated/prisma/client";
import { lockSubmissionUser } from "@/lib/submission-accounting";

export async function closeMembershipLeftovers(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
) {
  // before the project row, as submit does, so no ship of theirs lands between read and delete
  await lockSubmissionUser(tx, userId);
  await tx.project.update({
    where: { id: projectId },
    data: { inviteCode: null, inviteCodeRotatedAt: null },
  });
  await releaseUncountedNames(tx, projectId, userId);
}

// a counted name stays claimed, as the claim is the double-dip guard. the rest must go:
// someone off the team can't unlink them, and they are refused on every other project
async function releaseUncountedNames(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
) {
  const ships = await tx.submission.findMany({
    where: {
      projectId,
      userId,
      OR: [{ status: { not: "REJECTED" } }, { creditsAwarded: { not: null } }],
    },
    select: { hackatimeWaived: true, hackatimeSourceProjects: true },
  });
  // an old tracked ship that doesn't say what it counted may have counted any of them
  if (ships.some((ship) => !ship.hackatimeWaived && ship.hackatimeSourceProjects.length === 0)) {
    return;
  }
  const counted = new Set(
    ships.flatMap((ship) => ship.hackatimeSourceProjects.map(plainName)),
  );
  const claims = await tx.projectHackatimeClaim.findMany({
    where: { projectId, userId },
    select: { name: true },
  });
  const free = claims.map((claim) => claim.name).filter((name) => !counted.has(plainName(name)));
  if (free.length === 0) return;
  await tx.projectHackatimeClaim.deleteMany({
    where: { projectId, userId, name: { in: free } },
  });
}

function plainName(name: string): string {
  return name.trim().toLowerCase();
}
