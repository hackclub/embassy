import { beforeEach, describe, expect, it, mock } from 'bun:test';

let allowed = true;
const assigned: string[] = [];

mock.module('@/lib/base-url', () => ({ getBaseUrl: () => 'http://localhost' }));
mock.module('@/lib/rate-limit', () => ({
	RATE_LIMITS: { publicPage: {} },
	rateLimitIdentifier: async () => ({ allowed })
}));
mock.module('@/lib/profile/publicProfile', () => ({
	findVisibleMaker: async (username: string) => {
		// unknown and banned are both null, a private page only reaches its owner
		if (username === 'ada') return { userId: 'owner', isPrivate: false };
		if (username === 'private') return { userId: 'owner', isPrivate: true };
		return null;
	}
}));
mock.module('@/lib/referrals', () => ({
	ensureReferralCode: async (userId: string) => {
		assigned.push(userId);
		return 'abcdefgh';
	}
}));

const { GET } = await import('./route');

const ask = async (username: string) => {
	const response = await GET(new Request(`http://localhost/u/${username}/join`), {
		params: Promise.resolve({ username })
	});
	return [response.status, [...response.headers], await response.text()];
};

beforeEach(() => {
	allowed = true;
	assigned.length = 0;
});

describe('join from a page', () => {
	it('sends a visitor to the maker referral link', async () => {
		const [status, headers] = await ask('ada');
		expect(status).toBe(307);
		expect(headers).toEqual([['location', 'http://localhost/r/abcdefgh']]);
	});

	it('answers unknown, private, banned and limited exactly alike', async () => {
		const answers = [await ask('nobody'), await ask('private'), await ask('banned')];
		allowed = false;
		answers.push(await ask('ada'));
		expect(answers[0]![1]).toEqual([['location', 'http://localhost/']]);
		for (const answer of answers) expect(answer).toEqual(answers[0]!);
		expect(assigned).toEqual([]);
	});
});
