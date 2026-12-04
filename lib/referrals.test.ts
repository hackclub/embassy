import { describe, expect, test } from 'bun:test';
import {
	attachFailureMessage,
	attachReferral,
	canStillBeReferred,
	ensureReferralCode,
	findReferrerByCode,
	generateReferralCode,
	listReferrals,
	normalizeReferralCode,
	referralKind,
	type ReferralShip
} from './referrals';

const now = new Date('2026-12-04T12:00:00Z');
const dayMs = 24 * 60 * 60 * 1000;

type FakeUser = {
	id: string;
	referralCode: string | null;
	bannedAt: Date | null;
	createdAt: Date;
	referredById?: string;
};

function fakeReferralClient(users: FakeUser[], existingReferredIds: string[] = []) {
	const referred = new Set(existingReferredIds);
	const created: { referrerId: string; referredUserId: string }[] = [];
	const client = {
		user: {
			findUnique: async ({ where }: { where: { id?: string; referralCode?: string } }) => {
				const user = users.find((candidate) =>
					where.id !== undefined ? candidate.id === where.id : candidate.referralCode === where.referralCode
				);
				if (!user) return null;
				return {
					id: user.id,
					slackId: null,
					bannedAt: user.bannedAt,
					createdAt: user.createdAt,
					referredBy: user.referredById ? { referrerId: user.referredById } : null
				};
			}
		},
		referral: {
			createMany: async ({
				data
			}: {
				data: { referrerId: string; referredUserId: string }[];
				skipDuplicates: boolean;
			}) => {
				const row = data[0]!;
				if (referred.has(row.referredUserId)) return { count: 0 };
				referred.add(row.referredUserId);
				created.push(row);
				return { count: 1 };
			}
		}
	} as never;
	return { client, created };
}

const referrer: FakeUser = {
	id: 'referrer',
	referralCode: 'k7m2xq9p',
	bannedAt: null,
	createdAt: new Date(now.getTime() - 60 * dayMs)
};
const newcomer: FakeUser = {
	id: 'newcomer',
	referralCode: null,
	bannedAt: null,
	createdAt: new Date(now.getTime() - 60 * 1000)
};

describe('normalizeReferralCode', () => {
	test('accepts a valid code in any case with surrounding space', () => {
		expect(normalizeReferralCode('  K7M2XQ9P ')).toBe('k7m2xq9p');
	});

	test('pulls the code out of a pasted link', () => {
		expect(normalizeReferralCode('https://embassy.example/r/k7m2xq9p/?utm=slack#top')).toBe(
			'k7m2xq9p'
		);
	});

	test('rejects ambiguous characters, wrong lengths and non-strings', () => {
		expect(normalizeReferralCode('k7m2xq9o')).toBeNull();
		expect(normalizeReferralCode('k7m2xq9l')).toBeNull();
		expect(normalizeReferralCode('k7m2xq9')).toBeNull();
		expect(normalizeReferralCode('k7m2xq9pp')).toBeNull();
		expect(normalizeReferralCode('')).toBeNull();
		expect(normalizeReferralCode(null)).toBeNull();
		expect(normalizeReferralCode(12345678)).toBeNull();
	});
});

describe('generateReferralCode', () => {
	test('produces codes that normalize to themselves', () => {
		for (let round = 0; round < 50; round++) {
			const code = generateReferralCode();
			expect(normalizeReferralCode(code)).toBe(code);
		}
	});

	test('maps picked indexes onto the alphabet', () => {
		expect(generateReferralCode(() => 0)).toBe('aaaaaaaa');
		expect(generateReferralCode((max) => max - 1)).toBe('99999999');
	});
});

describe('referralKind', () => {
	const ship = (overrides: Partial<ReferralShip>): ReferralShip => ({
		status: 'ACCEPTED',
		ariApprovedHours: null,
		hackatimeHours: null,
		...overrides
	});

	test('is passive with no ships', () => {
		expect(referralKind([])).toBe('passive');
	});

	test('is passive when no accepted ship reaches two approved hours', () => {
		expect(referralKind([ship({ ariApprovedHours: 1.5 }), ship({ ariApprovedHours: 1.9 })])).toBe(
			'passive'
		);
	});

	test('is active once one accepted ship has two approved hours', () => {
		expect(referralKind([ship({ ariApprovedHours: 1 }), ship({ ariApprovedHours: 2 })])).toBe(
			'active'
		);
	});

	test('does not add hours across ships', () => {
		expect(referralKind([ship({ ariApprovedHours: 1 }), ship({ ariApprovedHours: 1 })])).toBe(
			'passive'
		);
	});

	test('uses approved hours over tracked hours', () => {
		expect(referralKind([ship({ ariApprovedHours: 1, hackatimeHours: 9 })])).toBe('passive');
	});

	test('falls back to tracked hours when there is no approved figure', () => {
		expect(referralKind([ship({ hackatimeHours: 2.5 })])).toBe('active');
	});

	test('ignores ships that are not accepted', () => {
		expect(
			referralKind([
				ship({ status: 'SUBMITTED', hackatimeHours: 10 }),
				ship({ status: 'FRAUD_REVIEW', ariApprovedHours: 10 }),
				ship({ status: 'REJECTED', ariApprovedHours: 10 })
			])
		).toBe('passive');
	});

	test('treats float noise just under two hours as two hours', () => {
		expect(referralKind([ship({ ariApprovedHours: 119.999 / 60 })])).toBe('active');
	});
});

describe('canStillBeReferred', () => {
	test('allows accounts up to seven days old', () => {
		expect(canStillBeReferred(new Date(now.getTime() - 7 * dayMs), now)).toBe(true);
		expect(canStillBeReferred(new Date(now.getTime() - 7 * dayMs - 1), now)).toBe(false);
	});
});

describe('attachReferral', () => {
	test('links a new account to the code owner', async () => {
		const { client, created } = fakeReferralClient([referrer, newcomer]);
		const result = await attachReferral(
			{ referredUserId: newcomer.id, code: 'K7M2XQ9P', now },
			client
		);
		expect(result).toEqual({ attached: true, referrerId: referrer.id });
		expect(created).toEqual([{ referrerId: referrer.id, referredUserId: newcomer.id }]);
	});

	test('rejects malformed and unknown codes without writing', async () => {
		const { client, created } = fakeReferralClient([referrer, newcomer]);
		expect(await attachReferral({ referredUserId: newcomer.id, code: 'nope', now }, client)).toEqual(
			{ attached: false, reason: 'invalidCode' }
		);
		expect(
			await attachReferral({ referredUserId: newcomer.id, code: 'zzzzzzzz', now }, client)
		).toEqual({ attached: false, reason: 'unknownCode' });
		expect(created).toEqual([]);
	});

	test('rejects referring yourself', async () => {
		const freshReferrer = { ...referrer, createdAt: newcomer.createdAt };
		const { client, created } = fakeReferralClient([freshReferrer]);
		expect(
			await attachReferral({ referredUserId: referrer.id, code: 'k7m2xq9p', now }, client)
		).toEqual({ attached: false, reason: 'selfReferral' });
		expect(created).toEqual([]);
	});

	test('rejects codes owned by banned users', async () => {
		const { client, created } = fakeReferralClient([{ ...referrer, bannedAt: now }, newcomer]);
		expect(
			await attachReferral({ referredUserId: newcomer.id, code: 'k7m2xq9p', now }, client)
		).toEqual({ attached: false, reason: 'referrerBanned' });
		expect(created).toEqual([]);
	});

	test('rejects referring back the person who referred you', async () => {
		const { client, created } = fakeReferralClient([
			{ ...referrer, referredById: newcomer.id },
			newcomer
		]);
		expect(
			await attachReferral({ referredUserId: newcomer.id, code: 'k7m2xq9p', now }, client)
		).toEqual({ attached: false, reason: 'circularReferral' });
		expect(created).toEqual([]);
	});

	test('rejects accounts older than the attach window', async () => {
		const veteran = { ...newcomer, createdAt: new Date(now.getTime() - 30 * dayMs) };
		const { client, created } = fakeReferralClient([referrer, veteran]);
		expect(
			await attachReferral({ referredUserId: veteran.id, code: 'k7m2xq9p', now }, client)
		).toEqual({ attached: false, reason: 'accountTooOld' });
		expect(created).toEqual([]);
	});

	test('never replaces an existing referral', async () => {
		const { client, created } = fakeReferralClient([referrer, newcomer], [newcomer.id]);
		expect(
			await attachReferral({ referredUserId: newcomer.id, code: 'k7m2xq9p', now }, client)
		).toEqual({ attached: false, reason: 'alreadyReferred' });
		expect(created).toEqual([]);
	});

	test('is safe to retry', async () => {
		const { client, created } = fakeReferralClient([referrer, newcomer]);
		await attachReferral({ referredUserId: newcomer.id, code: 'k7m2xq9p', now }, client);
		const retry = await attachReferral(
			{ referredUserId: newcomer.id, code: 'k7m2xq9p', now },
			client
		);
		expect(retry).toEqual({ attached: false, reason: 'alreadyReferred' });
		expect(created).toHaveLength(1);
	});
});

describe('attachFailureMessage', () => {
	test('stays quiet when the account already has a referral', () => {
		expect(attachFailureMessage('alreadyReferred')).toBeNull();
	});

	test('does not reveal whether a code belongs to a banned user', () => {
		expect(attachFailureMessage('referrerBanned')).toBe(attachFailureMessage('unknownCode'));
	});
});

describe('findReferrerByCode', () => {
	test('returns the owner of a valid code', async () => {
		const { client } = fakeReferralClient([referrer]);
		expect(await findReferrerByCode('k7m2xq9p', client)).toEqual({
			id: referrer.id,
			slackId: null
		});
	});

	test('hides banned owners and bad codes', async () => {
		const { client } = fakeReferralClient([{ ...referrer, bannedAt: now }]);
		expect(await findReferrerByCode('k7m2xq9p', client)).toBeNull();
		expect(await findReferrerByCode('bad', client)).toBeNull();
	});
});

describe('ensureReferralCode', () => {
	function codeClient(initial: string | null, failures: unknown[] = []) {
		const state = { referralCode: initial, writes: 0 };
		const client = {
			user: {
				findUnique: async () => ({ referralCode: state.referralCode }),
				updateMany: async ({ data }: { data: { referralCode: string } }) => {
					state.writes += 1;
					const failure = failures.shift();
					if (failure) throw failure;
					if (state.referralCode) return { count: 0 };
					state.referralCode = data.referralCode;
					return { count: 1 };
				}
			}
		} as never;
		return { client, state };
	}

	test('returns the existing code without writing', async () => {
		const { client, state } = codeClient('k7m2xq9p');
		expect(await ensureReferralCode('user', client)).toBe('k7m2xq9p');
		expect(state.writes).toBe(0);
	});

	test('assigns a fresh code once', async () => {
		const { client, state } = codeClient(null);
		expect(await ensureReferralCode('user', client, () => 'abcd2345')).toBe('abcd2345');
		expect(state.referralCode).toBe('abcd2345');
	});

	test('retries with a new code after a collision', async () => {
		const { client } = codeClient(null, [{ code: 'P2002' }]);
		const codes = ['abcd2345', 'efgh6789'];
		expect(await ensureReferralCode('user', client, () => codes.shift()!)).toBe('efgh6789');
	});

	test('keeps a code another request assigned first', async () => {
		const state = { reads: 0 };
		const client = {
			user: {
				findUnique: async () => ({ referralCode: state.reads++ === 0 ? null : 'won2race' }),
				updateMany: async () => ({ count: 0 })
			}
		} as never;
		expect(await ensureReferralCode('user', client, () => 'abcd2345')).toBe('won2race');
	});

	test('surfaces errors that are not collisions', async () => {
		const { client } = codeClient(null, [new Error('db down')]);
		await expect(ensureReferralCode('user', client)).rejects.toThrow('db down');
	});
});

describe('listReferrals', () => {
	test('classifies rows and never selects real names', async () => {
		let query: Record<string, unknown> = {};
		const client = {
			referral: {
				findMany: async (args: Record<string, unknown>) => {
					query = args;
					return [
						{
							id: 'ref-1',
							createdAt: now,
							referredUser: {
								id: 'u1',
								slackId: 'U1',
								image: null,
								submissions: [{ status: 'ACCEPTED', ariApprovedHours: 3, hackatimeHours: 3 }]
							}
						},
						{
							id: 'ref-2',
							createdAt: now,
							referredUser: { id: 'u2', slackId: null, image: null, submissions: [] }
						}
					];
				}
			}
		} as never;
		const entries = await listReferrals('referrer', client);
		expect(entries.map((entry) => [entry.id, entry.kind])).toEqual([
			['ref-1', 'active'],
			['ref-2', 'passive']
		]);
		expect(query.where).toEqual({ referrerId: 'referrer', referredUser: { bannedAt: null } });
		const serialized = JSON.stringify(query.select);
		expect(serialized).not.toContain('"name"');
		expect(serialized).not.toContain('displayName');
		expect(serialized).not.toContain('email');
	});
});
