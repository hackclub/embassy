import { describe, expect, it, mock } from 'bun:test';
import {
	streakFreezeReply,
	streakFreezeTarget,
	superadminOnlyReply,
	type StreakFreezeLookupDeps
} from '@/lib/slackStreakFreeze';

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
