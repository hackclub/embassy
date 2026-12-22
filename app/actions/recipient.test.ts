import { beforeEach, describe, expect, mock, test } from 'bun:test';

const token = 'a'.repeat(64);
let state = 'AWAITING_RECIPIENT_DETAILS';
let open = true;
let allowed = true;
let saved: Record<string, unknown> | null = null;
const writes: string[] = [];

const write = (name: string) => async () => {
	writes.push(name);
};

mock.module('@/lib/prisma', () => ({
	prisma: {
		passportOrder: {
			findUnique: async () => ({
				id: 'order',
				currentState: state,
				recipientEmail: 'maker@example.test',
				recipientName: 'Maker'
			}),
			update: write('order'),
			updateMany: async ({ where }: { where: { currentState: string } }) => {
				if (where.currentState !== state) return { count: 0 };
				state = 'RECIPIENT_DETAILS_RECEIVED';
				writes.push('order');
				return { count: 1 };
			}
		},
		passportRecipient: { upsert: write('recipient'), findUnique: async () => saved },
		orderEvent: { create: write('event') }
	}
}));
mock.module('@/lib/flags', () => ({ recipientDetailsEnabled: () => open }));
mock.module('@/lib/rate-limit', () => ({
	rateLimit: async () => ({ allowed }),
	RATE_LIMITS: { recipient: {} }
}));
mock.module('@/lib/recipient-token', () => ({
	findOrderIdByRecipientToken: async (raw: string) => (raw === token ? 'order' : null)
}));
mock.module('@/lib/encryption', () => ({ encryptPII: async (value: string) => `sealed:${value}` }));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/request-id', () => ({ getRequestId: async () => 'request' }));
mock.module('@/lib/services/email.service', () => ({ deliverOrderEmail: write('email') }));
mock.module('next/headers', () => ({ headers: async () => new Headers() }));
mock.module('next/navigation', () => ({
	redirect: (path: string) => {
		throw new Error(`redirect ${path}`);
	}
}));

const actions = await import('./recipient');

function form(fields: Record<string, string | Blob> = {}) {
	const data = new FormData();
	for (const [name, value] of Object.entries({
		token,
		recipientName: 'Maker',
		recipientEmail: 'new@example.test',
		addressLine1: '1 Test Street',
		city: 'Testville',
		postalCode: '12345',
		country: 'GB',
		...fields
	})) {
		data.set(name, value);
	}
	return data;
}

const submits = [
	actions.submitRecipientNameAction,
	actions.submitRecipientEmailAction,
	actions.submitRecipientAddressAction,
	actions.submitRecipientPhotoAction,
	actions.submitRecipientEmergencyAction,
	actions.submitRecipientReviewAction
];

async function expectAllRefused(data: FormData) {
	for (const submit of submits) {
		expect((await submit(undefined, data))?.error).toBeDefined();
	}
	expect(writes).toEqual([]);
}

beforeEach(() => {
	state = 'AWAITING_RECIPIENT_DETAILS';
	open = true;
	allowed = true;
	saved = null;
	writes.length = 0;
});

describe('recipient link', () => {
	test('a wrong token changes nothing', async () => {
		await expectAllRefused(form({ token: 'b'.repeat(64) }));
	});

	test('a link stops working once the details are in', async () => {
		state = 'RECIPIENT_DETAILS_RECEIVED';
		await expectAllRefused(form());
	});

	test('a closed form and a rate limited caller change nothing', async () => {
		open = false;
		await expectAllRefused(form());
		open = true;
		allowed = false;
		await expectAllRefused(form());
	});

	test('a file that only claims to be an image is refused', async () => {
		const photo = new File(['<script></script>'], 'photo.png', { type: 'image/png' });
		const result = await actions.submitRecipientPhotoAction(undefined, form({ photo }));
		expect(result?.error).toBeDefined();
		expect(writes).toEqual([]);
	});

	test('the order is only confirmed once the address is saved', async () => {
		saved = { name: 'Maker', email: 'maker@example.test', city: 'sealed', country: 'sealed' };
		expect((await actions.submitRecipientReviewAction(undefined, form()))?.error).toBeDefined();
		expect(writes).toEqual([]);
		saved = { ...saved, addressLine1: 'sealed' };
		await expect(actions.submitRecipientReviewAction(undefined, form())).rejects.toThrow(
			`redirect /track/${token}`
		);
		expect(writes).toEqual(['order', 'event', 'email']);
	});

	test('a double click records one event and sends one email', async () => {
		saved = {
			name: 'Maker',
			email: 'maker@example.test',
			addressLine1: 'sealed',
			city: 'sealed',
			country: 'sealed'
		};
		await Promise.allSettled([
			actions.submitRecipientReviewAction(undefined, form()),
			actions.submitRecipientReviewAction(undefined, form())
		]);
		expect(writes).toEqual(['order', 'event', 'email']);
	});
});
