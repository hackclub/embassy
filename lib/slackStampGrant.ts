import { prisma } from '@/lib/prisma';
import { grantStamps } from '@/lib/services/stamp-grant.service';

export const maxStampsPerGrant = 50;
export const superadminOnlyStampReply = 'Granting stamps is for Embassy superadmins only.';

export interface StampGrantDeps {
	findSender: (slackId: string) => Promise<{ id: string; role: string } | null>;
	findBySlackId: (slackId: string) => Promise<{ id: string } | null>;
	findByEmail: (email: string) => Promise<{ id: string; slackId: string | null } | null>;
	grant: typeof grantStamps;
}

export const stampGrantDeps: StampGrantDeps = {
	findSender: (slackId) =>
		prisma.user.findUnique({
			where: { slackId },
			select: { id: true, role: true }
		}),
	findBySlackId: (slackId) => prisma.user.findUnique({ where: { slackId }, select: { id: true } }),
	findByEmail: (email) =>
		prisma.user.findFirst({
			where: { email: { equals: email, mode: 'insensitive' } },
			select: { id: true, slackId: true }
		}),
	grant: grantStamps
};

const unitWords: Record<string, number> = {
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
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19
};
const tensWords: Record<string, number> = {
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50
};

const unitPattern = 'one|two|three|four|five|six|seven|eight|nine';
const wordPattern = `(?:${Object.keys(tensWords).join('|')})(?:[\\s-](?:${unitPattern}))?|${Object.keys(unitWords).join('|')}`;
const countPattern = new RegExp(
	`(?<![\\w.])(-?\\d+(?:\\.\\d+)?|minus\\s+\\d+|${wordPattern})\\s+(?:(?:extra|more|free|bonus)\\s+)?stamps?\\b`
);
const emailPattern = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

function wordCount(word: string): number | null {
	const [tens, unit] = word.split(/[\s-]+/);
	if (tens && tens in tensWords)
		return (tensWords[tens] ?? 0) + (unit ? (unitWords[unit] ?? 0) : 0);
	return unitWords[word] ?? null;
}

export type StampCount =
	| { kind: 'ok'; count: number }
	| {
			kind: 'invalid';
			reason: 'negative' | 'decimal' | 'zero' | 'tooMany' | 'missing';
	  };

export type StampTarget =
	| { kind: 'slack'; slackId: string }
	| { kind: 'email'; email: string }
	| { kind: 'self' }
	| { kind: 'unclear' };

export interface StampGrantRequest {
	amount: StampCount;
	target: StampTarget;
}

function parseCount(rest: string): StampCount {
	const raw = countPattern.exec(rest)?.[1];
	if (!raw) return { kind: 'invalid', reason: 'missing' };
	if (raw.startsWith('-') || raw.startsWith('minus'))
		return { kind: 'invalid', reason: 'negative' };
	if (raw.includes('.')) return { kind: 'invalid', reason: 'decimal' };
	const count = /^\d/.test(raw) ? Number(raw) : wordCount(raw);
	if (count === null || count === undefined) return { kind: 'invalid', reason: 'missing' };
	if (count === 0) return { kind: 'invalid', reason: 'zero' };
	if (count > maxStampsPerGrant) return { kind: 'invalid', reason: 'tooMany' };
	return { kind: 'ok', count };
}

export function parseStampGrant(event: {
	text: string;
	mentions?: string[];
}): StampGrantRequest | null {
	const plain = event.text
		.replace(/<mailto:([^|>]+)(?:\|[^>]*)?>/gi, ' $1 ')
		.replace(/<@[A-Z0-9]+(?:\|[^>]*)?>/g, ' ');
	const emails = [
		...new Set((plain.match(emailPattern) ?? []).map((email) => email.toLowerCase()))
	];
	const rest = plain.replace(emailPattern, ' ').toLowerCase().replace(/\s+/g, ' ');
	if (!/\b(?:give|grant|add|award|gift|send)\b/.test(rest)) return null;
	if (!/\bstamps?\b/.test(rest)) return null;

	const mentions = [...new Set(event.mentions ?? [])];
	const self = /\b(?:me|myself)\b/.test(rest);
	const targetCount = mentions.length + emails.length + (self ? 1 : 0);
	let target: StampTarget = { kind: 'unclear' };
	if (targetCount === 1) {
		if (mentions[0]) target = { kind: 'slack', slackId: mentions[0] };
		else if (emails[0]) target = { kind: 'email', email: emails[0] };
		else target = { kind: 'self' };
	}
	return { amount: parseCount(rest), target };
}

const invalidReplies = {
	negative: 'I only give stamps, so the number has to be positive.',
	decimal: 'Stamps come in whole numbers.',
	zero: 'Say how many stamps to give, at least 1.',
	tooMany: `I give at most ${maxStampsPerGrant} stamps in one message.`,
	missing: `Say how many stamps to give, from 1 to ${maxStampsPerGrant}.`
} as const;

export async function stampGrantReply(
	input: StampGrantRequest & {
		senderSlackId: string;
		channel: string;
		ts: string;
	},
	deps: StampGrantDeps
): Promise<string> {
	const sender = await deps.findSender(input.senderSlackId).catch(() => null);
	if (sender?.role !== 'SUPERADMIN') return superadminOnlyStampReply;

	if (input.target.kind === 'unclear') {
		return 'Tell me exactly one person to give stamps to: tag them, give their email, or say "me".';
	}
	if (input.amount.kind === 'invalid') return invalidReplies[input.amount.reason];
	const amount = input.amount.count;

	let recipient: { id: string; slackId: string | null } | null;
	if (input.target.kind === 'self') {
		recipient = { id: sender.id, slackId: input.senderSlackId };
	} else if (input.target.kind === 'slack') {
		const found = await deps.findBySlackId(input.target.slackId);
		recipient = found ? { id: found.id, slackId: input.target.slackId } : null;
	} else {
		recipient = await deps.findByEmail(input.target.email);
	}
	if (!recipient) return "I couldn't find an Embassy account for that person.";

	const result = await deps.grant({
		userId: recipient.id,
		amount,
		messageKey: `${input.channel}:${input.ts}`,
		grantedByUserId: sender.id,
		grantedBySlackId: input.senderSlackId
	});
	if (!result.ok) return result.error;

	const who = recipient.slackId ? `<@${recipient.slackId}>` : 'that person';
	const holding = `${result.balance} ${result.balance === 1 ? 'stamp' : 'stamps'}`;
	const balance = recipient.slackId ? `${who} now has ${holding}.` : `They now have ${holding}.`;
	if (result.duplicate) return `That request was already handled. ${balance}`;
	return `Gave ${who} ${amount} ${amount === 1 ? 'stamp' : 'stamps'}. ${balance}`;
}
