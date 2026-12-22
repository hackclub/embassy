import { describe, expect, mock, test } from 'bun:test';
import type { McpActor } from '../shared';

mock.module('@/lib/viewerNames', () => ({
	slackNamesFor: async () => new Map([['U1', 'slack name']])
}));
mock.module('@/lib/prisma', () => ({ prisma: {} }));

const { actorNameSelect, actorNameResolver } = await import('./actorNames');

const user = { slackId: 'U1', displayName: 'preferred name' };

function actor(role: 'ADMIN' | 'SUPERADMIN') {
	return { userId: 'actor', role } as McpActor;
}

describe('names in MCP passport and shop reads', () => {
	test('below superadmin the preferred name is neither selected nor returned', async () => {
		expect(actorNameSelect(actor('ADMIN')).displayName).toBe(false);
		const nameOf = await actorNameResolver(actor('ADMIN'), [user]);
		expect(nameOf(user)).toBe('slack name');
		expect(nameOf({ slackId: null, displayName: 'preferred name' })).toBeNull();
	});

	test('a superadmin gets the preferred name', async () => {
		expect(actorNameSelect(actor('SUPERADMIN')).displayName).toBe(true);
		const nameOf = await actorNameResolver(actor('SUPERADMIN'), [user]);
		expect(nameOf(user)).toBe('preferred name');
	});
});
