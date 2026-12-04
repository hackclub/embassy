import { randomInt } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import { isUniqueViolation } from '@/lib/db-retry';
import { prisma } from '@/lib/prisma';

export const referralCookieName = 'embassyReferral';
export const referralCookieMaxAgeSeconds = 30 * 24 * 60 * 60;
export const activeReferralMinHours = 2;
export const referralAttachWindowDays = 7;

const referralCodeAlphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
const referralCodeLength = 8;
const referralCodePattern = new RegExp(`^[${referralCodeAlphabet}]{${referralCodeLength}}$`);
const codeAssignAttempts = 5;

export type ReferralKind = 'passive' | 'active';

export type AttachReferralFailure =
	| 'invalidCode'
	| 'unknownCode'
	| 'selfReferral'
	| 'referrerBanned'
	| 'circularReferral'
	| 'accountTooOld'
	| 'alreadyReferred';

export type AttachReferralResult =
	| { attached: true; referrerId: string }
	| { attached: false; reason: AttachReferralFailure };

export type ReferralShip = {
	status: string;
	ariApprovedHours: number | null;
	hackatimeHours: number | null;
};

export type ReferralEntry = {
	id: string;
	userId: string;
	slackId: string | null;
	image: string | null;
	joinedAt: Date;
	kind: ReferralKind;
};

type UserClient = Pick<Prisma.TransactionClient, 'user'>;
type ReferralClient = Pick<Prisma.TransactionClient, 'user' | 'referral'>;

export function generateReferralCode(pickIndex: (max: number) => number = randomInt): string {
	let code = '';
	for (let position = 0; position < referralCodeLength; position++) {
		code += referralCodeAlphabet[pickIndex(referralCodeAlphabet.length)];
	}
	return code;
}

export function normalizeReferralCode(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const lastSegment =
		raw
			.trim()
			.replace(/[?#].*$/, '')
			.replace(/\/+$/, '')
			.split('/')
			.pop() ?? '';
	const code = lastSegment.toLowerCase();
	return referralCodePattern.test(code) ? code : null;
}

export async function ensureReferralCode(
	userId: string,
	client: UserClient = prisma,
	makeCode: () => string = generateReferralCode
): Promise<string> {
	for (let attempt = 0; attempt < codeAssignAttempts; attempt++) {
		const current = await client.user.findUnique({
			where: { id: userId },
			select: { referralCode: true }
		});
		if (!current) throw new Error('user not found');
		if (current.referralCode) return current.referralCode;
		const candidate = makeCode();
		try {
			const claimed = await client.user.updateMany({
				where: { id: userId, referralCode: null },
				data: { referralCode: candidate }
			});
			if (claimed.count === 1) return candidate;
		} catch (error) {
			if (!isUniqueViolation(error)) throw error;
		}
	}
	throw new Error('could not assign a referral code');
}

export async function findReferrerByCode(
	raw: unknown,
	client: UserClient = prisma
): Promise<{ id: string; slackId: string | null } | null> {
	const code = normalizeReferralCode(raw);
	if (!code) return null;
	const referrer = await client.user.findUnique({
		where: { referralCode: code },
		select: { id: true, slackId: true, bannedAt: true }
	});
	if (!referrer || referrer.bannedAt) return null;
	return { id: referrer.id, slackId: referrer.slackId };
}

export function canStillBeReferred(createdAt: Date, now: Date = new Date()): boolean {
	return now.getTime() - createdAt.getTime() <= referralAttachWindowDays * 24 * 60 * 60 * 1000;
}

export async function attachReferral(
	input: { referredUserId: string; code: unknown; now?: Date },
	client: ReferralClient = prisma
): Promise<AttachReferralResult> {
	const code = normalizeReferralCode(input.code);
	if (!code) return { attached: false, reason: 'invalidCode' };
	const referrer = await client.user.findUnique({
		where: { referralCode: code },
		select: { id: true, bannedAt: true, referredBy: { select: { referrerId: true } } }
	});
	if (!referrer) return { attached: false, reason: 'unknownCode' };
	if (referrer.id === input.referredUserId) return { attached: false, reason: 'selfReferral' };
	if (referrer.bannedAt) return { attached: false, reason: 'referrerBanned' };
	if (referrer.referredBy?.referrerId === input.referredUserId) {
		return { attached: false, reason: 'circularReferral' };
	}
	const referred = await client.user.findUnique({
		where: { id: input.referredUserId },
		select: { createdAt: true }
	});
	if (!referred || !canStillBeReferred(referred.createdAt, input.now)) {
		return { attached: false, reason: 'accountTooOld' };
	}
	const created = await client.referral.createMany({
		data: [{ referrerId: referrer.id, referredUserId: input.referredUserId }],
		skipDuplicates: true
	});
	return created.count === 1
		? { attached: true, referrerId: referrer.id }
		: { attached: false, reason: 'alreadyReferred' };
}

export function attachFailureMessage(reason: AttachReferralFailure): string | null {
	switch (reason) {
		case 'invalidCode':
		case 'unknownCode':
		case 'referrerBanned':
			return "That referral code doesn't match anyone. Check it or leave it blank.";
		case 'selfReferral':
			return "That's your own referral code. Use your friend's code instead.";
		case 'circularReferral':
			return 'You referred that person, so they cannot refer you back.';
		case 'accountTooOld':
			return 'Referral codes only work for new accounts. Leave it blank to carry on.';
		case 'alreadyReferred':
			return null;
	}
}

// approved hours are floats from minutes, so 119.99 / 60 should still count as 2h
function approvedShipHours(ship: ReferralShip): number {
	if (ship.status !== 'ACCEPTED') return 0;
	return Math.round((ship.ariApprovedHours ?? ship.hackatimeHours ?? 0) * 100) / 100;
}

export function referralKind(ships: ReferralShip[]): ReferralKind {
	return ships.some((ship) => approvedShipHours(ship) >= activeReferralMinHours)
		? 'active'
		: 'passive';
}

export async function listReferrals(
	referrerId: string,
	client: Pick<Prisma.TransactionClient, 'referral'> = prisma
): Promise<ReferralEntry[]> {
	const rows = await client.referral.findMany({
		where: { referrerId, referredUser: { bannedAt: null } },
		orderBy: { createdAt: 'desc' },
		select: {
			id: true,
			createdAt: true,
			referredUser: {
				select: {
					id: true,
					slackId: true,
					image: true,
					submissions: {
						where: { status: 'ACCEPTED' },
						select: { status: true, ariApprovedHours: true, hackatimeHours: true }
					}
				}
			}
		}
	});
	return rows.map((row) => ({
		id: row.id,
		userId: row.referredUser.id,
		slackId: row.referredUser.slackId,
		image: row.referredUser.image,
		joinedAt: row.createdAt,
		kind: referralKind(row.referredUser.submissions)
	}));
}
