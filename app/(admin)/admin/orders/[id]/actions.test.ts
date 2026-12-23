import { beforeEach, describe, expect, mock, test } from 'bun:test';

let role = 'ADMIN';
let member = true;
let transitions = 0;
const writes: string[] = [];

const order = {
	id: 'order',
	orgId: 'org',
	currentState: 'DRAFTING',
	status: 'CONFIRMED',
	recipientEmail: 'old@example.test',
	recipientName: 'Old Name',
	recipientToken: null,
	note: null
};
const write = (name: string) => async () => {
	writes.push(name);
	return { id: name };
};
const ranks = ['PARTICIPANT', 'ORGANIZER', 'ADMIN', 'SUPERADMIN'];

mock.module('@/lib/prisma', () => ({
	prisma: {
		passportOrder: { findUnique: async () => order, update: write('order') },
		shipment: { create: write('shipment') },
		orderEvent: { create: write('event') },
		user: { findUnique: async () => null }
	}
}));
mock.module('@/lib/org', () => ({
	getCurrentUserWithRole: async () => ({ id: 'actor', role }),
	hasRole: (actual: string, required: string) => ranks.indexOf(actual) >= ranks.indexOf(required),
	hasPIIAccess: (actual: string) => actual === 'SUPERADMIN',
	isOrgMember: async () => member
}));
mock.module('@/lib/bypass', () => ({ isBypassUser: () => false }));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));
mock.module('@/lib/recipient-token', () => ({ revealRecipientToken: async () => null }));
mock.module('@/lib/services/email.service', () => ({ deliverOrderEmail: write('email') }));
mock.module('@/lib/services/order.service', () => ({
	InvalidOrderTransitionError: class extends Error {},
	updateOrderState: async () => {
		transitions++;
	}
}));
mock.module('next/navigation', () => ({
	redirect: () => {
		throw new Error('redirect');
	}
}));

const { updateOrderDetailsAction, updateOrderStateAction, createShipmentAction } =
	await import('./actions');

function form(fields: Record<string, string>) {
	const data = new FormData();
	for (const [name, value] of Object.entries({ orderId: 'order', ...fields })) {
		data.set(name, value);
	}
	return data;
}

const details = form({ recipientEmail: 'new@example.test' });
const cancel = form({ currentState: 'CANCELLED', status: 'CONFIRMED' });
const shipment = form({ carrier: 'Post', trackingNumber: 'ABC123' });

beforeEach(() => {
	role = 'ADMIN';
	member = true;
	transitions = 0;
	writes.length = 0;
	order.currentState = 'DRAFTING';
});

describe('admin order actions', () => {
	test('organizers cannot edit, move or ship an order', async () => {
		role = 'ORGANIZER';
		expect((await updateOrderDetailsAction(undefined, details))?.error).toBeDefined();
		expect((await updateOrderStateAction(undefined, cancel))?.error).toBeDefined();
		expect((await createShipmentAction(undefined, shipment))?.error).toBeDefined();
		expect(writes).toEqual([]);
		expect(transitions).toBe(0);
	});

	test('an admin of another org cannot touch the order', async () => {
		member = false;
		const move = form({ currentState: 'DRAFT_READY', status: 'CONFIRMED' });
		for (const result of [
			await updateOrderDetailsAction(undefined, form({ recipientEmail: order.recipientEmail })),
			await updateOrderStateAction(undefined, move),
			await createShipmentAction(undefined, shipment)
		]) {
			expect(result?.error).toContain('access');
		}
		expect(writes).toEqual([]);
		expect(transitions).toBe(0);
	});

	// the recipient link shows saved shipping details to whoever holds the address
	test('only a superadmin can redirect the order or rename the recipient', async () => {
		expect((await updateOrderDetailsAction(undefined, details))?.error).toContain('superadmin');
		const rename = form({ recipientEmail: order.recipientEmail, recipientName: 'New Name' });
		expect((await updateOrderDetailsAction(undefined, rename))?.error).toContain('superadmin');
		expect(writes).toEqual([]);
		role = 'SUPERADMIN';
		const both = form({ recipientEmail: 'new@example.test', recipientName: 'New Name' });
		expect((await updateOrderDetailsAction(undefined, both))?.ok).toBeDefined();
		expect(writes).toEqual(['order']);
	});

	test('an admin can still change the note, though their form has no name field', async () => {
		const noted = form({ recipientEmail: order.recipientEmail, note: 'gift wrap' });
		expect(await updateOrderDetailsAction(undefined, noted)).toEqual({ ok: 'Order updated.' });
		expect(writes).toEqual(['order']);
	});

	test('only a superadmin can cancel', async () => {
		expect((await updateOrderStateAction(undefined, cancel))?.error).toContain('superadmin');
		expect(transitions).toBe(0);
		role = 'SUPERADMIN';
		expect((await updateOrderStateAction(undefined, cancel))?.ok).toBeDefined();
		expect(transitions).toBe(1);
	});

	test('a cancelled or failed order gets no shipment and no shipped email', async () => {
		for (const [state, error] of [
			['CANCELLED', 'This order was cancelled.'],
			['ERROR', 'This order has an error.']
		] as const) {
			order.currentState = state;
			expect(await createShipmentAction(undefined, shipment)).toEqual({ error });
		}
		expect(writes).toEqual([]);
		expect(transitions).toBe(0);
	});
});
