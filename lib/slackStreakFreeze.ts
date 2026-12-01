import { prisma } from '@/lib/prisma';
import { fetchSlackDisplayName } from '@/lib/slack-avatar';
import {
	streakFreezeCount,
	type StreakFreezeCount
} from '@/lib/services/streak-freeze.service';

export interface StreakFreezeLookupDeps {
	senderRole: (slackId: string) => Promise<string | null>;
	findUser: (slackId: string) => Promise<{ id: string; name: string | null } | null>;
	freezeCount: (userId: string) => Promise<StreakFreezeCount>;
}

export const streakFreezeDeps: StreakFreezeLookupDeps = {
	senderRole: async (slackId) => {
		const sender = await prisma.user.findUnique({ where: { slackId }, select: { role: true } });
		return sender?.role ?? null;
	},
	findUser: async (slackId) => {
		const user = await prisma.user.findUnique({
			where: { slackId },
			select: { id: true }
		});
		return user ? { id: user.id, name: await fetchSlackDisplayName(slackId) } : null;
	},
	freezeCount: streakFreezeCount
};

export const superadminOnlyReply = 'Streak freeze look-ups are for Embassy superadmins only.';

export function streakFreezeTarget(event: { text: string; mentions?: string[] }): string | null {
	const target = event.mentions?.[0];
	if (!target) return null;
	const rest = event.text.replace(/<@[A-Z0-9]+(?:\|[^>]*)?>/g, '').trim();
	return rest === '' || /freez/i.test(rest) ? target : null;
}

export async function streakFreezeReply(
	input: { senderSlackId: string; targetSlackId: string },
	deps: StreakFreezeLookupDeps
): Promise<string> {
	const role = await deps.senderRole(input.senderSlackId).catch(() => null);
	if (role !== 'SUPERADMIN') return superadminOnlyReply;

	const user = await deps.findUser(input.targetSlackId);
	if (!user) return "I couldn't find an Embassy account linked to that Slack user.";

	const name = user.name?.trim() || 'That user';
	const { remaining, used } = await deps.freezeCount(user.id);
	const freezes = remaining === 1 ? 'streak freeze' : 'streak freezes';
	return `${name} has ${remaining} ${freezes} left (${used} used so far).`;
}
