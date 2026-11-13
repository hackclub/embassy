import { prisma } from '@/lib/prisma';
import { grantStreakFreeze } from '@/lib/services/streak-freeze.service';

const mentionPattern = /<@([A-Z0-9]+)(?:\|[^>]*)?>/g;
const freezeRequestPattern = /\b(?:give|grant)\b[\s\S]*\bstreak[\s-]*freezes?\b/i;

function botUserIdOf(authorizations: unknown): string | undefined {
	if (!Array.isArray(authorizations)) return undefined;
	for (const authorization of authorizations) {
		const { is_bot: isBot, user_id: userId } = (authorization ?? {}) as Record<string, unknown>;
		if (isBot === true && typeof userId === 'string') return userId;
	}
	return undefined;
}

export function mentionedSlackIds(input: {
	text: string;
	authorizations: unknown;
	isAppMention: boolean;
}): string[] {
	const mentions = [...input.text.matchAll(mentionPattern)].flatMap((match) => match[1] ?? []);
	// without authorizations, an app mention's first mention is the bot itself
	const botUserId =
		botUserIdOf(input.authorizations) ?? (input.isAppMention ? mentions[0] : undefined);
	return [...new Set(mentions.filter((slackId) => slackId !== botUserId))];
}

export function isFreezeRequest(event: { text: string; mentionedSlackIds?: string[] }): boolean {
	return Boolean(event.mentionedSlackIds?.length) && freezeRequestPattern.test(event.text);
}

function findUserBySlackId(slackId: string) {
	return prisma.user.findUnique({ where: { slackId }, select: { id: true, role: true } });
}

export async function runFreezeRequest(event: {
	userId: string;
	mentionedSlackIds?: string[];
}): Promise<string> {
	const requester = await findUserBySlackId(event.userId);
	if (requester?.role !== 'SUPERADMIN') {
		return 'Only Embassy superadmins can give streak freezes.';
	}

	const [targetSlackId, ...otherSlackIds] = event.mentionedSlackIds ?? [];
	if (!targetSlackId || otherSlackIds.length) {
		return 'Mention exactly one person to give a streak freeze to.';
	}

	const target = await findUserBySlackId(targetSlackId);
	if (!target) {
		return `<@${targetSlackId}> has no Embassy account yet, so there is nowhere to put a freeze. Ask them to sign in to Embassy first.`;
	}

	const result = await grantStreakFreeze(target.id);
	if (result.ok) return `Gave <@${targetSlackId}> a streak freeze for ${result.day} (UTC).`;
	if (result.reason === 'alreadyFrozen') {
		return `<@${targetSlackId}> already has a streak freeze for today.`;
	}
	return 'Streak freezes are not available yet. Try again later.';
}
