import { beforeEach, describe, expect, mock, test } from 'bun:test';

let role = 'ADMIN';
let keyContext: Record<string, string> | null = null;
let query: { where: Record<string, unknown>; select: Record<string, boolean> } | null = null;
const ranks = ['PARTICIPANT', 'ORGANIZER', 'ADMIN', 'SUPERADMIN'];
const row = { id: 'order', recipientName: 'Legal Name', recipientEmail: 'maker@example.test' };

mock.module('@/lib/prisma', () => ({
	prisma: {
		passportOrder: {
			findMany: async (args: NonNullable<typeof query>) => {
				query = args;
				return [Object.fromEntries(Object.entries(row).filter(([key]) => args.select[key]))];
			}
		},
		organizerYSWSMembership: { findMany: async () => [{ yswsId: 'mine' }] }
	}
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'actor', role }),
	hasRole: (actual: string, required: string) => ranks.indexOf(actual) >= ranks.indexOf(required),
	hasPIIAccess: (actual: string) => actual === 'SUPERADMIN'
}));
mock.module('@/lib/ysws-context', () => ({
	resolveAPIKeyContext: async () => keyContext,
	verifyYSWSAccess: async () => null
}));
mock.module('@/lib/rate-limit', () => ({
	rateLimit: async () => ({ allowed: true }),
	createRateLimitResponse: () => new Response(null, { status: 429 }),
	RATE_LIMITS: { orders: {} }
}));
mock.module('@/lib/services/email.service', () => ({ deliverOrderEmail: async () => {} }));

const { GET } = await import('./route');

async function read() {
	const response = await GET(new Request('http://localhost/api/orders'));
	return { status: response.status, body: await response.text() };
}

beforeEach(() => {
	role = 'ADMIN';
	keyContext = { actorType: 'user', orgId: 'org', actorId: 'actor' };
	query = null;
});

describe('reading passport orders', () => {
	test('without a key or session nothing is read', async () => {
		keyContext = null;
		expect((await read()).status).toBe(401);
		expect(query).toBeNull();
	});

	test('only a superadmin gets the recipient name', async () => {
		for (const below of ['ORGANIZER', 'ADMIN']) {
			role = below;
			expect((await read()).body).not.toContain('Legal Name');
		}
		role = 'SUPERADMIN';
		expect((await read()).body).toContain('Legal Name');
	});

	test('admins read their org, organizers only their own YSWS in it', async () => {
		await read();
		expect(query?.where).toEqual({ orgId: 'org' });
		role = 'ORGANIZER';
		await read();
		expect(query?.where).toEqual({ orgId: 'org', yswsId: { in: ['mine'] } });
	});

	test('an API key reads only the YSWS it belongs to', async () => {
		keyContext = { actorType: 'api', orgId: 'org', yswsId: 'keyed' };
		await read();
		expect(query?.where).toEqual({ yswsId: 'keyed' });
		keyContext = { actorType: 'api', orgId: 'org' };
		query = null;
		expect((await read()).status).toBe(400);
		expect(query).toBeNull();
	});
});
