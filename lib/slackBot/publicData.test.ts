import { afterAll, describe, expect, it, mock } from 'bun:test';

const realPrisma = { ...(await import('@/lib/prisma')) };
const realGoals = { ...(await import('@/lib/services/communityGoal.service')) };
const asked: { where: unknown }[] = [];
const item = (id: string, name: string, price: number, extra: object = {}) => ({
	id,
	name,
	description: null,
	price,
	stock: null,
	regionPrices: [],
	...extra
});
mock.module('@/lib/prisma', () => ({
	...realPrisma,
	prisma: {
		shopItem: {
			findMany: async (query: { where: unknown }) => {
				asked.push(query);
				return [
					item('a', 'Sticker pack', 15, { stock: 0 }),
					item('b', 'Flipper Zero', 455, {
						regionPrices: [
							{ region: 'in', price: 520, hidden: false },
							{ region: 'au', price: null, hidden: true },
							{ region: 'nowhere', price: 1, hidden: false }
						]
					}),
					item('c', 'Kindle', 370)
				];
			}
		}
	}
}));
mock.module('@/lib/services/communityGoal.service', () => ({
	...realGoals,
	getLockedItemIds: async () => new Set(['c'])
}));
const { findShopItems, readGuide } = await import('./publicData');
const { createSlackTools } = await import('@/lib/slack-ai-tools');

afterAll(() => {
	mock.module('@/lib/prisma', () => realPrisma);
	mock.module('@/lib/services/communityGoal.service', () => realGoals);
});

describe('shop lookup', () => {
	it('finds an item by name with its hours and other prices', async () => {
		const result = await findShopItems({ search: 'the flipper?' });
		expect(asked[0]!.where).toEqual({ isActive: true });
		expect(result.items).toHaveLength(1);
		expect(result.items[0]).toMatchObject({
			name: 'Flipper Zero',
			stamps: 455,
			hoursToEarn: 46,
			stampsInOtherRegions: { India: 520 }
		});
		expect(result.items[0]!.notAvailableIn).toHaveLength(1);
		expect(result.items[0]!.page).toEndWith('/me/shop/flipper-zero');
	});

	it('lists everything without a search and says what cannot be bought', async () => {
		const { found, items } = await findShopItems({ search: 7 });
		expect(found).toBe(3);
		expect(items.find((row) => row.name === 'Sticker pack')).toMatchObject({ soldOut: true });
		expect(items.find((row) => row.name === 'Kindle')).toMatchObject({
			lockedUntilCommunityGoal: true
		});
	});
});

describe('guide lookup', () => {
	it('reads a known guide and nothing else', async () => {
		const guide = await readGuide({ slug: 'website' });
		expect(guide.text?.length).toBeGreaterThan(200);
		const doc = await readGuide({ slug: 'journaling' });
		expect(doc.page).toEndWith('/docs/journaling');
		expect(doc.text?.length).toBeGreaterThan(200);
		for (const slug of ['../../.env', 'missing', undefined, 4]) {
			expect(await readGuide({ slug })).toHaveProperty('error', 'no_such_guide');
		}
	});
});

describe('channel lookups outside a direct message', () => {
	const methods: string[] = [];
	const call = async (method: string) => {
		methods.push(method);
		return {
			channels: [
				{ id: 'C1', name: 'general' },
				{ id: 'C2', name: 'staff', is_private: true }
			],
			messages: []
		};
	};

	it('leave private channels out', async () => {
		const tools = createSlackTools({ token: 'x', call, publicOnly: true });
		expect(JSON.stringify(await tools.run('slack_list_channels', {}))).not.toContain('staff');
		for (const name of ['slack_channel_history', 'slack_channel_stats', 'slack_channel_members']) {
			for (const channel of ['staff', 'C2']) {
				expect(await tools.run(name, { channel })).toHaveProperty('error');
			}
		}
		expect(new Set(methods)).toEqual(new Set(['conversations.list']));
	});

	it('keep them in a direct message', async () => {
		const tools = createSlackTools({ token: 'x', call });
		expect(JSON.stringify(await tools.run('slack_list_channels', {}))).toContain('staff');
	});
});
