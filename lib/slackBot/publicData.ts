import { itemSlugs } from '@/app/(site)/me/shop/itemSlugs';
import { getBaseUrl } from '@/lib/base-url';
import { CREDITS_PER_HOUR } from '@/lib/constants';
import { docs, findDoc, readDocBody } from '@/lib/docs';
import { findGuide, guides, readGuideBody } from '@/lib/guides';
import { prisma } from '@/lib/prisma';
import { getLockedItemIds } from '@/lib/services/communityGoal.service';
import { isShopRegion, shopRegionLabels } from '@/lib/shop-regions';

// what any signed-in maker can see on the site: never costs, sourcing or people

const maxItems = 12;
const maxGuideChars = 11_000;

function wordsOf(text: string): string[] {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export async function findShopItems(args: Record<string, unknown>) {
	const wanted = typeof args.search === 'string' ? wordsOf(args.search.slice(0, 100)) : [];
	const [items, locked] = await Promise.all([
		prisma.shopItem.findMany({
			where: { isActive: true },
			select: {
				id: true,
				name: true,
				description: true,
				price: true,
				stock: true,
				regionPrices: { select: { region: true, price: true, hidden: true } }
			},
			orderBy: { price: 'asc' }
		}),
		getLockedItemIds()
	]);
	const slugs = itemSlugs(items);
	const scored = items
		.map((item) => {
			const name = item.name.toLowerCase();
			const about = `${name} ${(item.description ?? '').toLowerCase()}`;
			const hits = wanted.filter((word) => about.includes(word)).length;
			return { item, score: hits + wanted.filter((word) => name.includes(word)).length };
		})
		.filter(({ score }) => wanted.length === 0 || score > 0)
		.sort((first, second) => second.score - first.score);

	return {
		found: scored.length,
		items: scored.slice(0, maxItems).map(({ item }) => {
			const regions = item.regionPrices.flatMap((row) =>
				isShopRegion(row.region) ? [{ ...row, label: shopRegionLabels[row.region] }] : []
			);
			const other = regions.filter((row) => !row.hidden && row.price !== null);
			const missing = regions.filter((row) => row.hidden);
			return {
				name: item.name,
				stamps: item.price,
				hoursToEarn: Math.ceil(item.price / CREDITS_PER_HOUR),
				...(other.length
					? { stampsInOtherRegions: Object.fromEntries(other.map((row) => [row.label, row.price])) }
					: {}),
				...(missing.length ? { notAvailableIn: missing.map((row) => row.label) } : {}),
				...(item.stock === 0 ? { soldOut: true } : {}),
				...(locked.has(item.id) ? { lockedUntilCommunityGoal: true } : {}),
				page: `${getBaseUrl()}/me/shop/${slugs.get(item.id) ?? item.id}`
			};
		})
	};
}

export async function readGuide(args: Record<string, unknown>) {
	const slug = typeof args.slug === 'string' ? args.slug : '';
	const doc = findDoc(slug);
	const page = doc ?? findGuide(slug);
	const body = doc ? readDocBody(slug) : readGuideBody(slug);
	if (!page || !body) {
		return { error: 'no_such_guide', slugs: [...docs, ...guides].map((known) => known.slug) };
	}
	return {
		title: page.title,
		page: `${getBaseUrl()}/${doc ? 'docs' : 'guides'}/${slug}`,
		text: body.slice(0, maxGuideChars)
	};
}
