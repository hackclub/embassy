import { beforeEach, describe, expect, mock, test } from 'bun:test';

let currentUser: { id: string } | null;
const updates: unknown[] = [];

mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => currentUser
}));
mock.module('@/lib/prisma', () => ({
	prisma: {
		user: {
			update: async (args: { data: { celebrateInSlack: boolean } }) => {
				updates.push(args);
				return { celebrateInSlack: args.data.celebrateInSlack };
			}
		}
	}
}));

const { PATCH } = await import('./route');

function patch(body: string): Promise<Response> {
	return PATCH(new Request('http://localhost/api/me/celebrations', { method: 'PATCH', body }));
}

beforeEach(() => {
	currentUser = { id: 'user-1' };
	updates.length = 0;
});

describe('PATCH /api/me/celebrations', () => {
	test('refuses signed-out callers', async () => {
		currentUser = null;
		expect((await patch('{"enabled":false}')).status).toBe(401);
		expect(updates).toEqual([]);
	});

	test('rejects a body without a boolean', async () => {
		for (const body of ['nope', 'null', '{}', '{"enabled":"no"}']) {
			expect((await patch(body)).status).toBe(400);
		}
		expect(updates).toEqual([]);
	});

	test('only ever updates the signed-in user', async () => {
		const response = await patch('{"enabled":false,"userId":"someone-else"}');
		expect(await response.json()).toEqual({ enabled: false });
		expect(updates).toEqual([
			{
				where: { id: 'user-1' },
				data: { celebrateInSlack: false },
				select: { celebrateInSlack: true }
			}
		]);
	});
});
