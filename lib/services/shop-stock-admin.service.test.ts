import { beforeEach, describe, expect, mock, test } from 'bun:test';

let stock: number | null = 3;

mock.module('@/lib/prisma', () => ({
	prisma: {
		shopItem: {
			findUnique: async () => ({ name: 'Sticker', stock }),
			updateMany: async ({
				where,
				data
			}: {
				where: { stock: number };
				data: { stock: number };
			}) => {
				if (where.stock !== stock) return { count: 0 };
				stock = data.stock;
				return { count: 1 };
			}
		}
	}
}));
mock.module('@/lib/audit', () => ({ auditLog: async () => {} }));

const { adjustShopItemStock } = await import('./shop-stock-admin.service');
const admin = { id: 'admin', role: 'ADMIN' as const };

beforeEach(() => {
	stock = 3;
});

describe('shop stock adjustments', () => {
	test('a change made in between is not overwritten', async () => {
		const results = await Promise.allSettled([
			adjustShopItemStock(admin, 'item', -1),
			adjustShopItemStock(admin, 'item', 5)
		]);
		expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
		expect<number | null>(stock).toBe(2);
	});

	test('stock never goes below zero and unlimited stock is left alone', async () => {
		await expect(adjustShopItemStock(admin, 'item', -4)).rejects.toMatchObject({
			code: 'conflict'
		});
		expect<number | null>(stock).toBe(3);
		stock = null;
		await expect(adjustShopItemStock(admin, 'item', 1)).rejects.toMatchObject({
			code: 'conflict'
		});
		expect<number | null>(stock).toBeNull();
	});

	test('only admins may adjust', async () => {
		await expect(
			adjustShopItemStock({ id: 'organizer', role: 'ORGANIZER' }, 'item', 1)
		).rejects.toMatchObject({ code: 'forbidden' });
		expect<number | null>(stock).toBe(3);
	});
});
