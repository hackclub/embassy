import { prisma } from "@/lib/prisma";
import { MAX_PROJECT_MEMBERS } from "@/lib/constants";
import type { Prisma } from "@/generated/prisma/client";

export class ProjectMembershipError extends Error {}

export async function projectMemberCount(projectId: string): Promise<number> {
  return prisma.projectMember.count({ where: { projectId } });
}

export async function isProjectMember(
  projectId: string,
  userId: string,
): Promise<boolean> {
  return (
    (await prisma.projectMember.count({ where: { projectId, userId } })) > 0
  );
}

export async function isProjectOwner(
  projectId: string,
  userId: string,
): Promise<boolean> {
  return (
    (await prisma.projectMember.count({
      where: { projectId, userId, role: "OWNER" },
    })) > 0
  );
}

export async function atMemberCap(projectId: string): Promise<boolean> {
  return (await projectMemberCount(projectId)) >= MAX_PROJECT_MEMBERS;
}

type ProjectMemberRow = NonNullable<
  Awaited<ReturnType<typeof prisma.projectMember.findUnique>>
>;

export async function requireProjectMember(
  projectId: string,
  userId: string,
): Promise<ProjectMemberRow> {
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  if (!member)
    throw new ProjectMembershipError("You aren't a member of this project.");
  return member;
}

export async function requireProjectOwner(
  projectId: string,
  userId: string,
): Promise<ProjectMemberRow> {
  const member = await requireProjectMember(projectId, userId);
  if (member.role !== "OWNER")
    throw new ProjectMembershipError("Only the project owner can do that.");
  return member;
}

export async function memberHasEvidence(
  tx: Prisma.TransactionClient,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const [claims, journal] = await Promise.all([
    tx.projectHackatimeClaim.count({ where: { projectId, userId } }),
    tx.journalEntry.count({ where: { projectId, userId } }),
  ]);
  return claims > 0 && journal > 0;
}

// a listed member with no tracked time or journal is a deadweight rider; they
// block the team from shipping until the owner removes them or they actually ship
export async function assertRosterShippingReady(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<void> {
  const members = await tx.projectMember.findMany({
    where: { projectId },
    include: { user: { select: { name: true, displayName: true } } },
  });
  const missing: string[] = [];
  for (const member of members) {
    if (!(await memberHasEvidence(tx, member.projectId, member.userId))) {
      missing.push(
        member.user.displayName ?? member.user.name ?? "an unnamed member",
      );
    }
  }
  if (missing.length === 0) return;
  const noun = missing.length === 1 ? "member has" : "members have";
  const names = missing.map((name) => `“${name}”`).join(", ");
  throw new ProjectMembershipError(
    `${names} ${noun} no tracked time or journal on this project yet. Ask the team to ship before submitting.`,
  );
}
