import { prisma } from "@/lib/prisma";
import { MAX_PROJECT_MEMBERS } from "@/lib/constants";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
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
    where: { projectId_userId: { projectId, userId }, project: { deletedAt: null } },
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
  const claims = await tx.projectHackatimeClaim.count({
    where: { projectId, userId },
  });
  return claims > 0;
}

export class RosterMissingEvidenceError extends ProjectMembershipError {
  readonly slackIds: (string | null)[];
  constructor(slackIds: (string | null)[]) {
    super(rosterShippingMessage(slackIds, new Map()));
    this.slackIds = slackIds;
  }
}

const slackNameLookupBudgetMs = 1500;

export function rosterShippingMessage(
  missingSlackIds: (string | null)[],
  namesBySlackId: ReadonlyMap<string, string>
): string {
  const named: string[] = [];
  let unnamedCount = 0;
  for (const slackId of missingSlackIds) {
    const slackName = slackId ? namesBySlackId.get(slackId) : undefined;
    if (slackName) named.push(`“${slackName}”`);
    else unnamedCount += 1;
  }
  const missingCount = named.length + unnamedCount;
  const unnamedLabel =
    named.length > 0
      ? `${unnamedCount} more`
      : unnamedCount === 1
        ? "One member"
        : `${unnamedCount} members`;
  const who = [...named, ...(unnamedCount > 0 ? [unnamedLabel] : [])].join(", ");
  const verb = missingCount === 1 ? "has" : "have";
  return `${who} ${verb} no tracked-time link on this project yet. Have the team link their Hackatime before submitting.`;
}

// a listed member who hasn't linked any tracked time is a deadweight rider;
// they block the team from shipping until the owner removes them or they link.
// names are resolved by the caller after the transaction so locks aren't held on slack
export async function assertRosterShippingReady(
  tx: Prisma.TransactionClient,
  projectId: string
): Promise<void> {
  const members = await tx.projectMember.findMany({
    where: { projectId },
    include: { user: { select: { slackId: true } } }
  });
  const missingSlackIds: (string | null)[] = [];
  for (const member of members) {
    if (await memberHasEvidence(tx, member.projectId, member.userId)) continue;
    missingSlackIds.push(member.user.slackId);
  }
  if (missingSlackIds.length > 0) throw new RosterMissingEvidenceError(missingSlackIds);
}

export async function withRosterNames(
  error: RosterMissingEvidenceError
): Promise<ProjectMembershipError> {
  const wanted = [
    ...new Set(error.slackIds.filter((slackId): slackId is string => Boolean(slackId)))
  ];
  const namesBySlackId = new Map<string, string>();
  await Promise.all(
    wanted.map(async (slackId) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const name = await Promise.race([
        fetchSlackDisplayName(slackId),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), slackNameLookupBudgetMs);
        })
      ]);
      clearTimeout(timer);
      if (name) namesBySlackId.set(slackId, name);
    })
  );
  return new ProjectMembershipError(rosterShippingMessage(error.slackIds, namesBySlackId));
}

// the project array is the owner's list; collaborators ship from their own claims
export async function shipperHackatimeProjects(
  db: Prisma.TransactionClient,
  project: { id: string; hackatimeProjects: string[] },
  userId: string,
): Promise<string[]> {
  const claims = await db.projectHackatimeClaim.findMany({
    where: { projectId: project.id, userId },
    select: { name: true },
  });
  let names = claims.map((claim) => claim.name);
  if (names.length === 0) {
    const ownerRow = await db.projectMember.count({
      where: { projectId: project.id, userId, role: "OWNER" },
    });
    if (ownerRow > 0) names = project.hackatimeProjects;
  }
  return [...new Set(names.filter(Boolean))].sort();
}
