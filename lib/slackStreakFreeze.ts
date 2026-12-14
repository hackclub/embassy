import { prisma } from '@/lib/prisma';
import { fetchSlackDisplayName } from '@/lib/slack-avatar';
import {
	grantStreakFreezes,
	streakFreezeCount,
	type GrantFreezeResult,
	type StreakFreezeCount
} from '@/lib/services/streak-freeze.service';

export interface StreakFreezeLookupDeps {
	senderRole: (slackId: string) => Promise<string | null>;
	findUser: (slackId: string) => Promise<{ id: string; name: string | null } | null>;
	freezeCount: (userId: string) => Promise<StreakFreezeCount>;
}

export const streakFreezeDeps: StreakFreezeLookupDeps = {
	senderRole: async (slackId) => {
		const sender = await prisma.user.findUnique({
			where: { slackId },
			select: { role: true }
		});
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

export interface StreakFreezeGrantDeps {
	findSender: (slackId: string) => Promise<{ id: string; role: string } | null>;
	findUserId: (slackId: string) => Promise<string | null>;
	grant: typeof grantStreakFreezes;
}

export const streakFreezeGrantDeps: StreakFreezeGrantDeps = {
	findSender: (slackId) =>
		prisma.user.findUnique({
			where: { slackId },
			select: { id: true, role: true }
		}),
	findUserId: async (slackId) => {
		const user = await prisma.user.findUnique({
			where: { slackId },
			select: { id: true }
		});
		return user?.id ?? null;
	},
	grant: grantStreakFreezes
};

export const maxFreezesPerGrant = 10;
export const superadminOnlyGrantReply = 'Granting streak freezes is for Embassy superadmins only.';

const countWords: Record<string, number> = {
	a: 1,
	an: 1,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10
};

export interface StreakFreezeGrantRequest {
	targetSlackId: string | null;
	count: number;
}

export function parseStreakFreezeGrant(event: {
	text: string;
	mentions?: string[];
}): StreakFreezeGrantRequest | null {
	const rest = event.text
		.replace(/<@[A-Z0-9]+(?:\|[^>]*)?>/g, ' ')
		.toLowerCase()
		.replace(/\s+/g, ' ');
	if (!/\b(?:give|grant|add|award|gift|send)\b/.test(rest)) return null;
	const freezeWord = /(streak[\s-]?)?(freezes?)\b/.exec(rest);
	if (!freezeWord) return null;

	const counted =
		/(?<![\w.])(-?\d{1,4}|minus\s+\d{1,4}|an?|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:extra|more|free|bonus)\s+)?(?:streak[\s-]?)?freezes?\b/.exec(
			rest
		);
	// a bare "freeze" only counts as a grant when a number comes with it
	if (!freezeWord[1] && !counted) return null;
	const isSingular = freezeWord[2] === 'freeze';
	const rawCount = counted?.[1];
	const negative = rawCount?.startsWith('-') || rawCount?.startsWith('minus');
	const parsed = rawCount ? (countWords[rawCount] ?? Number(rawCount.replace(/\D/g, ''))) : null;
	const count = negative ? -1 : (parsed ?? (isSingular ? 1 : 0));
	const mentions = event.mentions ?? [];
	return { targetSlackId: mentions.length === 1 ? (mentions[0] ?? null) : null, count };
}

export async function streakFreezeGrantReply(
	input: StreakFreezeGrantRequest & {
		senderSlackId: string;
		channel: string;
		ts: string;
	},
	deps: StreakFreezeGrantDeps
): Promise<string> {
	const sender = await deps.findSender(input.senderSlackId).catch(() => null);
	if (sender?.role !== 'SUPERADMIN') return superadminOnlyGrantReply;

	if (!input.targetSlackId) return 'Tag exactly one person to give streak freezes to.';
	if (input.count < 1 || input.count > maxFreezesPerGrant) {
		return `Say how many streak freezes to give, from 1 to ${maxFreezesPerGrant}.`;
	}
	const userId = await deps.findUserId(input.targetSlackId);
	if (!userId) return "I couldn't find an Embassy account linked to that Slack user.";

	const result: GrantFreezeResult = await deps.grant({
		userId,
		count: input.count,
		messageKey: `${input.channel}:${input.ts}`,
		grantedByUserId: sender.id,
		grantedBySlackId: input.senderSlackId
	});
	if (!result.ok) return result.error;

	const { remaining } = result.balance;
	const freezes = remaining === 1 ? 'streak freeze' : 'streak freezes';
	const balance = `<@${input.targetSlackId}> now has ${remaining} ${freezes} left.`;
	if (result.duplicate) return `That request was already handled. ${balance}`;
	const granted = input.count === 1 ? 'streak freeze' : 'streak freezes';
	return `Gave <@${input.targetSlackId}> ${input.count} ${granted}. ${balance}`;
}
