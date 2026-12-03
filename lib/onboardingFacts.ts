import { prisma } from '@/lib/prisma';
import { isHackatimeConfigured } from '@/lib/hackatime';
import {
	buildOnboardingProgress,
	shouldShowOnboarding,
	type OnboardingProgress
} from '@/lib/onboarding';

export async function loadOnboarding(
	userId: string
): Promise<{ progress: OnboardingProgress; visible: boolean } | null> {
	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: {
			slackChannelJoinedAt: true,
			hackatimeLinkedAt: true,
			onboardingDismissedAt: true,
			_count: {
				select: {
					projects: true,
					memberProjects: true,
					journalEntries: true,
					hackatimeClaims: true,
					submissions: true
				}
			}
		}
	});
	if (!user) return null;

	const journalLinkCount = await prisma.project.count({
		where: {
			journalUrl: { not: null },
			OR: [{ userId }, { members: { some: { userId } } }]
		}
	});

	const progress = buildOnboardingProgress(
		{
			slackChannelJoined: user.slackChannelJoinedAt !== null,
			hackatimeLinked: user.hackatimeLinkedAt !== null,
			projectCount: user._count.projects + user._count.memberProjects,
			journalCount: user._count.journalEntries,
			journalLinkCount,
			hackatimeClaimCount: user._count.hackatimeClaims,
			submissionCount: user._count.submissions
		},
		{
			slackUrl: process.env.NEXT_PUBLIC_SLACK_EMBASSY_URL?.trim() || null,
			hackatimeConfigured: isHackatimeConfigured()
		}
	);

	return { progress, visible: shouldShowOnboarding(progress, user.onboardingDismissedAt) };
}
