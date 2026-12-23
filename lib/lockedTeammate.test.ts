import { beforeEach, expect, mock, test } from 'bun:test';

let measured: Record<string, object> = {};

const user = (slackId: string) => ({ displayName: null, email: `${slackId}@example.test`, slackId });
const members = [
	{ userId: 'owner', user: user('S1') },
	{ userId: 'teammate', user: user('S2') }
];

mock.module('@/lib/prisma', () => ({
	prisma: {
		projectMember: { findMany: async () => members },
		submission: { findMany: async () => [] }
	}
}));
mock.module('@/lib/shipMeasure', () => ({
	measureShip: async (_project: unknown, userId: string) => measured[userId]
}));
const realRemade = await import('@/lib/remadeProject');
mock.module('@/lib/remadeProject', () => ({ ...realRemade, paidShipsBeforeRemake: async () => [] }));
mock.module('@/lib/slack-avatar', () => ({ fetchSlackDisplayName: async () => 'Robin' }));
const realMembership = await import('@/lib/membership');
mock.module('@/lib/membership', () => ({
	...realMembership,
	shipperHackatimeProjects: async () => ['alpha']
}));

const { prepareShippers } = await import('@/lib/team-submission');
const project = { id: 'p1', hackatimeProjects: [], track: 'hardware' };

beforeEach(() => {
	measured = {
		owner: { kind: 'journal', seconds: 5 * 3600, approvedShips: 1 },
		teammate: { kind: 'missing', names: ['alpha'], approvedShips: 0 }
	};
});

test('the team learns which teammate has to fix their Hackatime project', async () => {
	const result = await prepareShippers(project, 'owner');
	expect(result).toEqual({
		code: 'hackatime-missing',
		error:
			"Your teammate “Robin” has to fix this before the team can submit: alpha isn't on your Hackatime account. Edit the project and pick the exact Hackatime name from the list, then submit again. If you renamed it in Hackatime just now, wait a minute for the list to refresh and try again."
	});
});

test('with the teammate removed the owner can ship', async () => {
	const teammate = members.pop()!;
	const result = await prepareShippers(project, 'owner');
	members.push(teammate);
	expect(result).toMatchObject({ shippers: [{ userId: 'owner', trackedSeconds: 5 * 3600 }] });
});
