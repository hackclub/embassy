import { beforeEach, describe, expect, mock, test } from 'bun:test';

let targetRole = 'SUPERADMIN';
let otherSuperadmins = 0;
let membershipsDropped = 0;
let roleWrites = 0;

mock.module('@/lib/prisma', () => ({
	prisma: {
		user: {
			findUnique: async () => ({ id: 'target', email: 'target@example.test', role: targetRole }),
			count: async () => otherSuperadmins,
			update: async () => {
				roleWrites++;
			}
		},
		organizerYSWSMembership: {
			deleteMany: async () => {
				membershipsDropped++;
			}
		},
		$transaction: async (writes: Promise<unknown>[]) => Promise.all(writes)
	}
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));

const { changeUserRole } = await import('./roleChange.service');

function change(role: 'PARTICIPANT' | 'ORGANIZER' | 'ADMIN') {
	return changeUserRole({
		actor: { userId: 'actor', auditActor: 'actor', actorType: 'ADMIN' },
		actorEmail: 'actor@example.test',
		target: { id: 'target' },
		role
	});
}

beforeEach(() => {
	process.env.SUPERADMIN_EMAILS = '';
	targetRole = 'SUPERADMIN';
	otherSuperadmins = 0;
	membershipsDropped = 0;
	roleWrites = 0;
});

describe('role changes', () => {
	test('the last superadmin cannot be demoted', async () => {
		await expect(change('ADMIN')).rejects.toMatchObject({ kind: 'conflict' });
		expect(roleWrites).toBe(0);
		otherSuperadmins = 1;
		await change('ADMIN');
		expect(roleWrites).toBe(1);
	});

	test('dropping below organizer removes YSWS access, staying an organizer keeps it', async () => {
		targetRole = 'ADMIN';
		await change('ORGANIZER');
		expect(membershipsDropped).toBe(0);
		await change('PARTICIPANT');
		expect(membershipsDropped).toBe(1);
	});
});
