import { beforeEach, describe, expect, mock, test } from 'bun:test';

let role = 'ADMIN';
let signedIn = true;
const ranks = ['PARTICIPANT', 'ORGANIZER', 'ADMIN', 'SUPERADMIN'];
const mineKey = 'wom_shared_prefix_mine_secret';
const otherKey = 'wom_shared_prefix_other_secret';

// both keys share a prefix, so only the hash tells the programs apart
const programs = [
	{ id: 'other', orgId: 'otherOrg', apiKeyHash: otherKey },
	{ id: 'mine', orgId: 'org', apiKeyHash: mineKey }
].map((program) => ({ ...program, apiKeyScopes: ['orders:read'], apiKeyLastUsed: new Date() }));

const orders = [
	{ id: 'mineOrder', orgId: 'org', yswsId: 'mine', recipientName: 'Mine Legal Name' },
	{ id: 'siblingOrder', orgId: 'org', yswsId: 'sibling', recipientName: 'Sibling Legal Name' },
	{ id: 'otherOrder', orgId: 'otherOrg', yswsId: 'other', recipientName: 'Other Legal Name' }
];

type Where = { orgId?: string; yswsId?: string | { in: string[] } };

function matches(order: (typeof orders)[number], where: Where) {
	const program = where.yswsId;
	return (
		(!where.orgId || order.orgId === where.orgId) &&
		(!program ||
			(typeof program === 'string' ? order.yswsId === program : program.in.includes(order.yswsId)))
	);
}

mock.module('@/lib/prisma', () => ({
	prisma: {
		ySWS: {
			findMany: async () => programs,
			findFirst: async () => ({ id: 'mine' })
		},
		orgMember: { findFirst: async () => ({ orgId: 'org' }) },
		organizerYSWSMembership: { findMany: async () => [{ yswsId: 'mine' }] },
		passportOrder: {
			findMany: async ({ where, select }: { where: Where; select: Record<string, boolean> }) =>
				orders
					.filter((order) => matches(order, where))
					.map((order) => Object.fromEntries(Object.entries(order).filter(([key]) => select[key])))
		}
	}
}));
mock.module('@/lib/org', () => ({
	API_KEY_PREFIX_LEN: 'wom_shared_prefix'.length,
	verifyApiKeyHash: async (key: string, hash: string) => key === hash,
	getCurrentUserWithRole: async () => (signedIn ? { id: 'actor', role } : null),
	hasRole: (actual: string, required: string) => ranks.indexOf(actual) >= ranks.indexOf(required),
	hasPIIAccess: (actual: string) => actual === 'SUPERADMIN'
}));
mock.module('@/auth', () => ({
	auth: async () => (signedIn ? { user: { id: 'actor' } } : null)
}));
mock.module('@/lib/bypass', () => ({
	isBypassUser: () => false,
	isAuthBypassEnabled: () => false
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/request-id', () => ({ getClientInfo: async () => ({}) }));
mock.module('@/lib/rate-limit', () => ({
	rateLimit: async () => ({ allowed: true }),
	createRateLimitResponse: () => new Response(null, { status: 429 }),
	RATE_LIMITS: { orders: {} }
}));
mock.module('@/lib/services/email.service', () => ({ deliverOrderEmail: async () => {} }));

const { GET } = await import('./route');

async function read(headers: Record<string, string> = {}, query = '') {
	const response = await GET(new Request(`http://localhost/api/orders${query}`, { headers }));
	const body = await response.text();
	const ids: string[] = response.ok
		? JSON.parse(body).orders.map((order: { id: string }) => order.id)
		: [];
	return { status: response.status, body, ids };
}

beforeEach(() => {
	role = 'ADMIN';
	signedIn = true;
});

describe('reading passport orders', () => {
	test('without a key or session nothing is read', async () => {
		signedIn = false;
		expect((await read()).status).toBe(401);
		expect((await read({ authorization: 'Bearer wom_shared_prefix_wrong_secret' })).status).toBe(
			401
		);
	});

	test('a key only ever sees the orders of its own program', async () => {
		role = 'SUPERADMIN';
		const keyHeaders: Record<string, string>[] = [
			{ authorization: `Bearer ${mineKey}` },
			{ 'x-api-key': mineKey }
		];
		for (const headers of keyHeaders) {
			expect((await read(headers, '?yswsId=other&orgId=otherOrg')).ids).toEqual(['mineOrder']);
		}
		signedIn = false;
		expect((await read({ 'x-api-key': otherKey })).ids).toEqual(['otherOrder']);
	});

	test('a signed in organizer without a key gets their program and no names', async () => {
		role = 'ORGANIZER';
		const result = await read();
		expect(result.ids).toEqual(['mineOrder']);
		expect(result.body).not.toContain('Legal Name');
		expect(result.body).not.toContain('recipientName');
	});

	test('an admin reads their org without names, a superadmin with them', async () => {
		const result = await read();
		expect(result.ids).toEqual(['mineOrder', 'siblingOrder']);
		expect(result.body).not.toContain('Legal Name');
		role = 'SUPERADMIN';
		expect((await read()).body).toContain('Mine Legal Name');
	});
});
