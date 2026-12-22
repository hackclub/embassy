import { beforeEach, describe, expect, it, mock } from 'bun:test';

let role: string;
let outcome: string;

mock.module('@/lib/prisma', () => ({
	prisma: {
		passportOrder: {
			findUnique: async () => ({ id: 'order-1', orgId: 'org-1', yswsId: 'ysws-1' })
		}
	}
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'actor-1', role }),
	hasRole: () => true,
	hasPIIAccess: (actual: string) => actual === 'SUPERADMIN',
	generateApiKeyWithExpiry: async () => null
}));
mock.module('@/lib/ysws-context', () => ({
	verifyYSWSAccess: async () => ({ orgId: 'org-1', yswsId: 'ysws-1' })
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/rate-limit', () => ({
	rateLimitIdentifier: async () => ({ allowed: true }),
	RATE_LIMITS: { keyRotation: {} }
}));
mock.module('@/lib/recipient-token', () => ({
	newRecipientToken: async () => ({ raw: 'raw-token' }),
	storeRecipientToken: async () => {}
}));
mock.module('@/lib/services/email.service', () => ({
	deliverOrderEmail: async () => outcome
}));

const { regenerateTrackingTokenAction } = await import('@/app/actions/org');

async function regenerate(): Promise<string> {
	const data = new FormData();
	data.set('orderId', 'order-1');
	return (await regenerateTrackingTokenAction(undefined, data))?.ok ?? '';
}

beforeEach(() => {
	role = 'ORGANIZER';
});

describe('new tracking link message', () => {
	it.each([
		['sent', 'has been emailed'],
		['queued', 'waiting to be sent'],
		['failed', 'could not be sent'],
		['skipped', 'No email was sent']
	])('says what happened when the email was %s', async (result, words) => {
		outcome = result;
		const message = await regenerate();
		expect(message).toContain(words);
		if (result !== 'sent') expect(message).not.toContain('has been emailed');
		expect(message).not.toContain('raw-token');
	});

	it('tells a superadmin the link and what happened to the email', async () => {
		role = 'SUPERADMIN';
		outcome = 'failed';
		const message = await regenerate();
		expect(message).toContain('raw-token');
		expect(message).toContain('could not be sent');
	});
});
