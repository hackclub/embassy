import { describe, expect, it, mock } from 'bun:test';

const cancelPassport = mock(async (args: { where: { shopOrderId: string } }) => args);
const tx = {
	shopOrder: {
		findUnique: async () => ({
			id: 'order',
			userId: 'maker',
			creditsSpent: 0,
			quantity: 1,
			item: { id: 'item', name: 'Passport', category: 'renamed', stock: null }
		}),
		updateMany: async () => ({ count: 1 })
	},
	passportOrder: { updateMany: cancelPassport }
};
mock.module('@/lib/prisma', () => ({
	prisma: { $transaction: async (run: (client: typeof tx) => unknown) => run(tx) }
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => undefined }));

const { refundOrder } = await import('./shop.service');

describe('refunding after the item was edited', () => {
	it('still cancels the passport made for that order', async () => {
		await refundOrder('order', { id: 'admin', actorType: 'ADMIN' });
		expect(cancelPassport.mock.calls[0]?.[0].where.shopOrderId).toBe('order');
	});
});
