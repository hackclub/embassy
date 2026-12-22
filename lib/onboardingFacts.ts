import { isHackatimeConfigured } from "@/lib/hackatime";
import { buildOnboardingProgress, type OnboardingProgress } from "@/lib/onboarding";
import { prisma } from "@/lib/prisma";

export async function loadOnboarding(userId: string): Promise<OnboardingProgress> {
  const ownProjects = {
    deletedAt: null,
    OR: [{ userId }, { members: { some: { userId } } }],
  };
  const [user, latestProject, journalLinkCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        slackChannelJoinedAt: true,
        hackatimeLinkedAt: true,
        _count: { select: { journalEntries: true, hackatimeClaims: true, submissions: true } },
      },
    }),
    prisma.project.findFirst({
      where: ownProjects,
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
    prisma.project.count({ where: { ...ownProjects, journalUrl: { not: null } } }),
  ]);

  return buildOnboardingProgress(
    {
      slackChannelJoined: Boolean(user?.slackChannelJoinedAt),
      hackatimeLinked: Boolean(user?.hackatimeLinkedAt),
      latestProjectId: latestProject?.id ?? null,
      journalCount: user?._count.journalEntries ?? 0,
      journalLinkCount,
      hackatimeClaimCount: user?._count.hackatimeClaims ?? 0,
      submissionCount: user?._count.submissions ?? 0,
    },
    {
      slackUrl: process.env.NEXT_PUBLIC_SLACK_EMBASSY_URL?.trim() || null,
      hackatimeConfigured: isHackatimeConfigured(),
    },
  );
}
