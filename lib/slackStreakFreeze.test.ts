import { describe, expect, it, mock } from 'bun:test';
import {
	maxFreezesPerGrant,
	parseStreakFreezeGrant,
	streakFreezeGrantReply,
	streakFreezeReply,
	streakFreezeTarget,
	superadminOnlyGrantReply,
	superadminOnlyReply,
	type StreakFreezeGrantDeps,
	type StreakFreezeLookupDeps
} from '@/lib/slackStreakFreeze';
import { freezeBalance, type GrantFreezeResult } from '@/lib/services/streak-freeze.service';

function lookupDeps(overrides: Partial<StreakFreezeLookupDeps> = {}) {
	return {
		senderRole: mock(async (slackId: string) => (slackId === 'UBOSS' ? 'SUPERADMIN' : null)),
		findUser: mock(async (slackId: string) =>
			slackId === 'UMUFEED' ? { id: 'user-mufeed', name: 'mufeed' } : null
		),
		freezeCount: mock(async () => ({ remaining: 1, used: 2 })),
		...overrides
	};
}

const request = { senderSlackId: 'UBOSS', targetSlackId: 'UMUFEED' };

describe('streakFreezeTarget', () => {
	it('treats a bare tag or a freeze question as a look-up', () => {
		expect(streakFreezeTarget({ text: '', mentions: ['UMUFEED'] })).toBe('UMUFEED');
		expect(
			streakFreezeTarget({ text: 'how many freezes does <@UMUFEED> have?', mentions: ['UMUFEED'] })
		).toBe('UMUFEED');
	});

	it('leaves other questions about a tagged user to the assistant', () => {
		expect(
			streakFreezeTarget({ text: 'what did <@UMUFEED> post today?', mentions: ['UMUFEED'] })
		).toBeNull();
		expect(streakFreezeTarget({ text: 'streak freeze?' })).toBeNull();
	});
});

describe('streakFreezeReply', () => {
	it("reports the tagged user's remaining freezes to a superadmin", async () => {
		const deps = lookupDeps();
		expect(await streakFreezeReply(request, deps)).toBe(
			'mufeed has 1 streak freeze left (2 used so far).'
		);
		expect(deps.freezeCount).toHaveBeenCalledWith('user-mufeed');
	});

	it('pluralises a count of zero', async () => {
		const deps = lookupDeps({ freezeCount: async () => ({ remaining: 0, used: 3 }) });
		expect(await streakFreezeReply(request, deps)).toBe(
			'mufeed has 0 streak freezes left (3 used so far).'
		);
	});

	for (const role of [null, 'PARTICIPANT', 'ORGANIZER', 'ADMIN']) {
		it(`refuses ${role ?? 'an unlinked sender'} without reading the target`, async () => {
			const deps = lookupDeps({ senderRole: async () => role });
			expect(await streakFreezeReply(request, deps)).toBe(superadminOnlyReply);
			expect(deps.findUser).not.toHaveBeenCalled();
			expect(deps.freezeCount).not.toHaveBeenCalled();
		});
	}

	it('fails closed when the role lookup fails', async () => {
		const deps = lookupDeps({
			senderRole: async () => {
				throw new Error('database unavailable');
			}
		});
		expect(await streakFreezeReply(request, deps)).toBe(superadminOnlyReply);
		expect(deps.findUser).not.toHaveBeenCalled();
	});

	it('says so when the tagged Slack user has no Embassy account', async () => {
		const deps = lookupDeps();
		expect(await streakFreezeReply({ ...request, targetSlackId: 'USTRANGER' }, deps)).toBe(
			"I couldn't find an Embassy account linked to that Slack user."
		);
		expect(deps.freezeCount).not.toHaveBeenCalled();
	});
});

describe('parseStreakFreezeGrant', () => {
	const mentions = ['UMUFEED'];

	it('reads digit counts and mention forms', () => {
		expect(parseStreakFreezeGrant({ text: 'give <@UMUFEED> 1 streak freeze', mentions })).toEqual({
			targetSlackId: 'UMUFEED',
			count: 1
		});
		expect(
			parseStreakFreezeGrant({ text: 'grant <@UMUFEED|mufeed> 3 streak freezes', mentions })
		).toEqual({ targetSlackId: 'UMUFEED', count: 3 });
	});

	it('reads word counts and ignores case', () => {
		expect(
			parseStreakFreezeGrant({ text: 'GIVE ONE STREAK FREEZE TO <@UMUFEED>', mentions })
		).toEqual({ targetSlackId: 'UMUFEED', count: 1 });
		expect(
			parseStreakFreezeGrant({ text: 'Give <@UMUFEED> two streak freezes', mentions })?.count
		).toBe(2);
		expect(
			parseStreakFreezeGrant({ text: 'give <@UMUFEED> a streak freeze', mentions })?.count
		).toBe(1);
	});

	it('treats a bare singular freeze as one and a bare plural as unspecified', () => {
		expect(parseStreakFreezeGrant({ text: 'give <@UMUFEED> streak freeze', mentions })?.count).toBe(
			1
		);
		expect(
			parseStreakFreezeGrant({ text: 'give <@UMUFEED> streak freezes', mentions })?.count
		).toBe(0);
	});

	it('needs exactly one tagged user', () => {
		expect(parseStreakFreezeGrant({ text: 'give 1 streak freeze' })?.targetSlackId).toBeNull();
		expect(
			parseStreakFreezeGrant({ text: 'give <@UA> <@UB> 1 streak freeze', mentions: ['UA', 'UB'] })
				?.targetSlackId
		).toBeNull();
	});

	it('leaves status questions and unrelated text alone', () => {
		expect(
			parseStreakFreezeGrant({ text: 'how many freezes does <@UMUFEED> have?', mentions })
		).toBeNull();
		expect(parseStreakFreezeGrant({ text: '', mentions })).toBeNull();
		expect(parseStreakFreezeGrant({ text: 'give <@UMUFEED> a cookie', mentions })).toBeNull();
	});

	it('does not turn a grant request into a look-up', () => {
		const event = { text: 'give <@UMUFEED> 1 streak freeze', mentions };
		expect(parseStreakFreezeGrant(event)).not.toBeNull();
		expect(streakFreezeTarget({ text: 'how many freezes does <@UMUFEED> have?', mentions })).toBe(
			'UMUFEED'
		);
	});
});

function grantDeps(overrides: Partial<StreakFreezeGrantDeps> = {}) {
	const seenKeys = new Set<string>();
	const grant = mock(
		async (input: { messageKey: string; count: number }): Promise<GrantFreezeResult> => {
			const duplicate = seenKeys.has(input.messageKey);
			seenKeys.add(input.messageKey);
			return { ok: true, duplicate, balance: { remaining: 1 + input.count, used: 0 } };
		}
	);
	return {
		findSender: mock(async (slackId: string) =>
			slackId === 'UBOSS'
				? { id: 'user-boss', role: 'SUPERADMIN' }
				: { id: 'user-x', role: 'ADMIN' }
		),
		findUserId: mock(async (slackId: string) => (slackId === 'UMUFEED' ? 'user-mufeed' : null)),
		grant,
		...overrides
	} as StreakFreezeGrantDeps & { grant: typeof grant };
}

const grantRequest = {
	senderSlackId: 'UBOSS',
	targetSlackId: 'UMUFEED',
	count: 1,
	channel: 'CSTAFF',
	ts: '1700000000.000100'
};

describe('streakFreezeGrantReply', () => {
	it('grants for a superadmin and reports the new balance', async () => {
		const deps = grantDeps();
		expect(await streakFreezeGrantReply({ ...grantRequest, count: 2 }, deps)).toBe(
			'Gave <@UMUFEED> 2 streak freezes. <@UMUFEED> now has 3 streak freezes left.'
		);
		expect(deps.grant).toHaveBeenCalledWith({
			userId: 'user-mufeed',
			count: 2,
			messageKey: 'CSTAFF:1700000000.000100',
			grantedByUserId: 'user-boss',
			grantedBySlackId: 'UBOSS'
		});
	});

	it('refuses everyone else before touching the target', async () => {
		for (const senderSlackId of ['UOTHER', 'UNLINKED']) {
			const deps = grantDeps({
				findSender: async (slackId) =>
					slackId === 'UOTHER' ? { id: 'user-x', role: 'ADMIN' } : null
			});
			expect(await streakFreezeGrantReply({ ...grantRequest, senderSlackId }, deps)).toBe(
				superadminOnlyGrantReply
			);
			expect(deps.findUserId).not.toHaveBeenCalled();
			expect(deps.grant).not.toHaveBeenCalled();
		}
	});

	it('fails closed when the sender lookup fails', async () => {
		const deps = grantDeps({
			findSender: async () => {
				throw new Error('database unavailable');
			}
		});
		expect(await streakFreezeGrantReply(grantRequest, deps)).toBe(superadminOnlyGrantReply);
		expect(deps.grant).not.toHaveBeenCalled();
	});

	it('does not grant twice for a retried Slack message', async () => {
		const deps = grantDeps();
		await streakFreezeGrantReply(grantRequest, deps);
		const retry = await streakFreezeGrantReply(grantRequest, deps);
		expect(retry).toBe(
			'That request was already handled. <@UMUFEED> now has 2 streak freezes left.'
		);
		expect(deps.grant.mock.calls.map(([input]) => input.messageKey)).toEqual([
			'CSTAFF:1700000000.000100',
			'CSTAFF:1700000000.000100'
		]);
	});

	it('rejects a missing target and out-of-range counts without granting', async () => {
		const deps = grantDeps();
		expect(await streakFreezeGrantReply({ ...grantRequest, targetSlackId: null }, deps)).toBe(
			'Tag exactly one person to give streak freezes to.'
		);
		for (const count of [0, maxFreezesPerGrant + 1]) {
			expect(await streakFreezeGrantReply({ ...grantRequest, count }, deps)).toContain(
				'Say how many'
			);
		}
		expect(deps.grant).not.toHaveBeenCalled();
	});

	it('says so when the tagged user has no Embassy account', async () => {
		const deps = grantDeps();
		expect(
			await streakFreezeGrantReply({ ...grantRequest, targetSlackId: 'USTRANGER' }, deps)
		).toBe("I couldn't find an Embassy account linked to that Slack user.");
		expect(deps.grant).not.toHaveBeenCalled();
	});
});

describe('freezeBalance', () => {
	it('adds unspent grants to an unused free freeze', () => {
		expect(freezeBalance({ freeUsed: false, grantedTotal: 2, grantedUsed: 0 })).toBe(3);
		expect(freezeBalance({ freeUsed: true, grantedTotal: 2, grantedUsed: 1 })).toBe(1);
		expect(freezeBalance({ freeUsed: true, grantedTotal: 1, grantedUsed: 3 })).toBe(0);
	});
});
